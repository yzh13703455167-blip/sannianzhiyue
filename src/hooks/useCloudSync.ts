import { switchAccountWorkspace } from "../domain/accountWorkspace";
import { saveToStorage } from "../domain/storage";
import type { PasswordAccount } from "../domain/passwordAccount";
import {
  loadStudySettings,
  saveStudySettings,
  STUDY_SETTINGS_EVENT,
} from "../domain/studySettings";
/**
 * 云端自动同步的 React 接入层。
 *
 * 四条触发线：
 *   1. 本地记录变化后 1.8 秒防抖上传；
 *   2. 待上传的本机改动遇到网络问题时，联网或 5 分钟后重试；
 *   3. 登录或手动点「立即同步」时取回云端进度；
 *   4. 首页进前台、恢复网络或打开账号页时，超过新鲜期才自动取回。
 *
 * 所有写入都经过 syncOnce 的「拉取 → 合并 → 带 revision 上传」，
 * 因此即使两台设备同一秒操作，也不会有一方被静默覆盖。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { SAVE_APP_ID } from "../config/variant";
import type { TrainRecord } from "../domain/records";
import {
  deriveContentKey,
  generateRecoveryKey,
  keyCheckFor,
  normalizeRecoveryKey,
  parseRecoveryInput,
  vaultIdFor,
} from "../domain/cloud/crypto";
import {
  docFromRecords,
  mergeAll,
  mergeDocs,
  sameRecords,
  type CloudDoc,
} from "../domain/cloud/doc";
import {
  clearCloudConfig,
  clearMirror,
  defaultDeviceName,
  loadCloudConfig,
  loadMirror,
  randomId,
  saveCloudConfig,
  saveMirror,
  type CloudConfig,
} from "../domain/cloud/local";
import {
  CloudApi,
  CloudError,
  checkAnonKey,
  describeCloudError,
  normalizeServerUrl,
} from "../domain/cloud/supabase";
import { fetchCloudDoc, syncOnce } from "../domain/cloud/sync";

const SYNC_DEBOUNCE_MS = 1_800;
const UPLOAD_RETRY_MS = 5 * 60_000;
const SYNC_FRESH_MS = 60_000;

const ENV_URL = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const ENV_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

export const DEFAULT_SERVER = { url: ENV_URL, anonKey: ENV_KEY };
export const HAS_DEFAULT_SERVER = ENV_URL.length > 0 && ENV_KEY.length > 0;

export type CloudPhase =
  "off" | "idle" | "syncing" | "synced" | "offline" | "error";

export interface CloudSnapshot {
  phase: CloudPhase;
  config: CloudConfig | null;
  /** 最近一次失败原因或提示 */
  message: string | null;
  revision: number;
  remoteRecords: number;
  lastSyncedAt: number | null;
  pending: boolean;
}

export type ActionResult = { ok: true } | { ok: false; error: string };

export interface ConnectInput {
  /** 恢复密钥或恢复包 */
  text: string;
  /** 恢复包里没有地址时使用；留空则用构建时内置地址 */
  url?: string;
  anonKey?: string;
}

export interface CreateInput {
  url?: string;
  anonKey?: string;
  /** 不传则自动生成 */
  recoveryKey?: string;
}

export interface CloudActions {
  createVault: (
    input?: CreateInput,
  ) => Promise<ActionResult & { recoveryKey?: string }>;
  connect: (input: ConnectInput) => Promise<ActionResult & { added?: number }>;
  syncNow: () => Promise<void>;
  syncOnOpen: (afterReconnect?: boolean) => Promise<void>;
  disconnect: () => Promise<void>;
  enterAccount: (
    account: PasswordAccount,
    secret: string,
    registration: boolean,
  ) => Promise<ActionResult>;
  leaveAccount: () => Promise<void>;
  overwriteCloudWithLocal: () => Promise<ActionResult>;
  replaceLocalWithCloud: () => Promise<ActionResult>;
  dismissMessage: () => void;
}

export interface CloudOptions {
  onWorkspaceChange?: () => void;
  records: TrainRecord[];
  mutation: { seq: number; kind: "append" | "replace" | "reset" };
  /** 本机此前是否存过存档；false 且存在镜像时自动恢复 */
  hadLocalSave: boolean;
  onApply: (records: TrainRecord[]) => void;
  /** 破坏性替换（会先存快照），只用于「用云端覆盖本机」 */
  onReplaceLocal: (records: TrainRecord[]) => void;
  notify: (message: string) => void;
}

function newConfig(input: {
  url: string;
  anonKey: string;
  secret: string;
  vaultId: string;
  keyCheck: string;
}): CloudConfig {
  const now = Date.now();
  return {
    version: 1,
    url: input.url,
    anonKey: input.anonKey,
    vaultId: input.vaultId,
    keyCheck: input.keyCheck,
    secret: input.secret,
    deviceId: randomId("dev"),
    deviceName: defaultDeviceName(),
    epoch: 1,
    epochAt: now,
    lastRevision: 0,
    lastSyncedAt: null,
    pendingUpload: true,
    createdAt: now,
  };
}

function resolveServer(
  urlInput?: string,
  keyInput?: string,
): { ok: true; url: string; anonKey: string } | { ok: false; error: string } {
  const urlRaw = (urlInput ?? "").trim() || ENV_URL;
  const keyRaw = (keyInput ?? "").trim() || ENV_KEY;
  const urlCheck = normalizeServerUrl(urlRaw);
  if (!urlCheck.ok) return { ok: false, error: urlCheck.error };
  const keyCheck = checkAnonKey(keyRaw);
  if (!keyCheck.ok) return { ok: false, error: keyCheck.error };
  return { ok: true, url: urlCheck.url, anonKey: keyCheck.key };
}

export function useCloudSync(options: CloudOptions): {
  state: CloudSnapshot;
  actions: CloudActions;
} {
  const [state, setState] = useState<CloudSnapshot>({
    phase: "off",
    config: null,
    message: null,
    revision: 0,
    remoteRecords: 0,
    lastSyncedAt: null,
    pending: false,
  });

  const configRef = useRef<CloudConfig | null>(null);
  const recordsRef = useRef(options.records);
  const onApplyRef = useRef(options.onApply);
  const onReplaceLocalRef = useRef(options.onReplaceLocal);
  const notifyRef = useRef(options.notify);
  const busyRef = useRef(false);
  const lastAttemptRef = useRef<{ vaultId: string; at: number; networkFailed: boolean } | null>(null);
  const rerunRef = useRef(false);
  const bootedRef = useRef(false);
  const retryableRef = useRef(true);
  const applyingCloudSettingsRef = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  recordsRef.current = options.records;
  onApplyRef.current = options.onApply;
  onReplaceLocalRef.current = options.onReplaceLocal;
  notifyRef.current = options.notify;

  const patch = useCallback((next: Partial<CloudSnapshot>) => {
    setState((prev) => ({ ...prev, ...next }));
  }, []);

  const persistConfig = useCallback((next: CloudConfig) => {
    configRef.current = next;
    saveCloudConfig(next);
    setState((prev) => ({ ...prev, config: next }));
  }, []);

  const applyCloudSettings = useCallback((settings: Parameters<typeof saveStudySettings>[0]) => {
    applyingCloudSettingsRef.current = true;
    try {
      saveStudySettings(settings);
    } finally {
      applyingCloudSettingsRef.current = false;
    }
  }, []);

  const runSync = useCallback(
    async (
      reason: "auto" | "manual" | "open" | "retry",
    ): Promise<{ ok: boolean; error?: string }> => {
      const cfg = configRef.current;
      if (!cfg) return { ok: false, error: "尚未启用云端存档" };
      if (busyRef.current) {
        if (reason !== "open") rerunRef.current = true;
        return { ok: false, error: "正在同步中" };
      }
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = null;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        retryableRef.current = true;
        patch({
          phase: "offline",
          message: cfg.pendingUpload
            ? "当前没有网络，本机改动会在联网后重新上传"
            : "当前没有网络，可继续使用本机进度",
        });
        return { ok: false, error: "当前没有网络" };
      }
      busyRef.current = true;
      const attempt = { vaultId: cfg.vaultId, at: Date.now(), networkFailed: false };
      lastAttemptRef.current = attempt;
      patch({ phase: "syncing", message: null });

      try {
        const key = await deriveContentKey(cfg.secret, cfg.vaultId);
        const api = new CloudApi({ url: cfg.url, anonKey: cfg.anonKey });
        // 记住这次同步出发时的记录：如果期间用户又点了按钮 / 清空，
        // 迟到的合并结果就不能直接盖回去，必须用新状态重跑一次。
        const localRecordsAtStart = recordsRef.current;
        const settingsAtStart = JSON.stringify(loadStudySettings());
        const localDoc = docFromRecords(localRecordsAtStart, {
          settings: loadStudySettings(),
          epoch: cfg.epoch,
          epochAt: cfg.epochAt,
          device: cfg.deviceId,
        });

        const out = await syncOnce({
          api,
          vaultId: cfg.vaultId,
          app: SAVE_APP_ID,
          keyCheck: cfg.keyCheck,
          key,
          localDoc,
          baseRevision: cfg.lastRevision,
          device: cfg.deviceName,
        });

        // 同步期间可能发生清空、导入、断开或换账号；迟到的请求不得回滚代数。
        const currentConfig = configRef.current;
        if (
          !currentConfig ||
          currentConfig.vaultId !== cfg.vaultId ||
          currentConfig.epoch !== cfg.epoch ||
          currentConfig.epochAt !== cfg.epochAt
        ) {
          rerunRef.current = Boolean(currentConfig?.pendingUpload);
          return { ok: true };
        }
        const changed = !sameRecords(out.doc.records, recordsRef.current);
        if (
          recordsRef.current !== localRecordsAtStart ||
          JSON.stringify(loadStudySettings()) !== settingsAtStart
        ) {
          // 同步途中本地又变了：丢掉这次结果，带着最新记录再同步一轮
          patch({ pending: true });
          rerunRef.current = true;
          return { ok: true };
        }
        const nextConfig: CloudConfig = {
          ...cfg,
          epoch: out.doc.epoch,
          epochAt: out.doc.epochAt,
          lastRevision: out.revision,
          lastSyncedAt: Date.now(),
          pendingUpload: false,
        };

        retryableRef.current = true;
        persistConfig(nextConfig);
        if (changed) {
          recordsRef.current = out.doc.records;
          onApplyRef.current(out.doc.records);
          if (out.addedFromRemote > 0) {
            notifyRef.current(`已从云端同步 ${out.addedFromRemote} 条新记录`);
          }
        }

        if (
          out.doc.settings &&
          JSON.stringify(out.doc.settings) !==
            JSON.stringify(loadStudySettings())
        )
          applyCloudSettings(out.doc.settings);
        const mirrorDoc: CloudDoc = { ...out.doc, records: out.doc.records };
        patch({
          phase: "synced",
          message: null,
          revision: out.revision,
          remoteRecords: out.doc.records.length,
          lastSyncedAt: nextConfig.lastSyncedAt,
          pending: false,
        });
        await saveMirror(nextConfig, mirrorDoc);

        if (out.droppedFromRemote > 0) {
          notifyRef.current(
            `云端有 ${out.droppedFromRemote} 条记录格式非法，已忽略（经验按单词数重算）`,
          );
        }
        return { ok: true };
      } catch (err) {
        const message = describeCloudError(err);
        const offline = err instanceof CloudError && err.code === "network";
        attempt.networkFailed = offline;
        retryableRef.current = offline || (err instanceof CloudError && err.code === "server");
        patch({ phase: offline ? "offline" : "error", message });
        return { ok: false, error: message };
      } finally {
        busyRef.current = false;
        if (rerunRef.current) {
          rerunRef.current = false;
          setTimeout(() => void runSync("retry"), 50);
        }
      }
    },
    [applyCloudSettings, patch, persistConfig],
  );

  // ── 启动只读本地配置和镜像 ────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let cfg = loadCloudConfig();
      if (!cfg) {
        const mirror = await loadMirror();
        if (cancelled) return;
        if (mirror) {
          cfg = mirror.config;
          saveCloudConfig(cfg);
          configRef.current = cfg;
          if (!options.hadLocalSave && mirror.doc.records.length > 0) {
            if (mirror.doc.settings) applyCloudSettings(mirror.doc.settings);
            recordsRef.current = mirror.doc.records;
            onApplyRef.current(mirror.doc.records);
            notifyRef.current(
              `本机存档被清空过，已从本地镜像恢复 ${mirror.doc.records.length} 条记录`,
            );
          }
        }
      }
      if (cancelled) return;

      if (cfg) {
        configRef.current = cfg;
        setState((prev) => ({
          ...prev,
          config: cfg,
          phase: "idle",
          revision: cfg.lastRevision,
          lastSyncedAt: cfg.lastSyncedAt,
          pending: Boolean(cfg.pendingUpload),
        }));
      }
      bootedRef.current = true;
      if (cfg?.pendingUpload) {
        // A reload can cancel the original debounce before it uploads the local change.
        queueMicrotask(() => {
          if (!cancelled && configRef.current?.pendingUpload && navigator.onLine) {
            void runSync("retry");
          }
        });
      }
    })();
    return () => {
      cancelled = true;
    };
    // 只在挂载时跑一次：这里读的是初始状态，后续由 mutation 触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyCloudSettings, runSync]);

  const scheduleUpload = useCallback((replace = false) => {
    const cfg = configRef.current;
    if (!cfg) return;
    if (replace) {
      // 整份替换 / 清空：提升代数，让这次选择在合并时胜出
      persistConfig({ ...cfg, epoch: cfg.epoch + 1, epochAt: Date.now(), pendingUpload: true });
    } else if (!cfg.pendingUpload) {
      persistConfig({ ...cfg, pendingUpload: true });
    }
    patch({ pending: true });
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => void runSync("auto"), SYNC_DEBOUNCE_MS);
  }, [patch, persistConfig, runSync]);

  // ── 本地记录或设置变化 → 合并上传 ──────────────────────────────
  useEffect(() => {
    if (!bootedRef.current || options.mutation.seq === 0) return;
    scheduleUpload(options.mutation.kind !== "append");
  }, [options.mutation.seq, options.mutation.kind, scheduleUpload]);

  useEffect(() => {
    const changed = () => {
      if (!applyingCloudSettingsRef.current) scheduleUpload();
    };
    window.addEventListener(STUDY_SETTINGS_EVENT, changed);
    return () => {
      window.removeEventListener(STUDY_SETTINGS_EVENT, changed);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [scheduleUpload]);

  // 只为待上传的本机改动安排重试；正常闲置没有定时网络请求。
  useEffect(() => {
    if (!state.pending || state.phase === "syncing" || !retryableRef.current) return;
    const retry = () => {
      if (!busyRef.current && configRef.current?.pendingUpload && navigator.onLine) {
        void runSync("auto");
      }
    };
    const timer = setInterval(retry, UPLOAD_RETRY_MS);
    window.addEventListener("online", retry);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", retry);
    };
  }, [state.pending, state.phase, runSync]);

  // ── 本机镜像：即使还没上传，也要落一份到 IndexedDB ──────────────────
  useEffect(() => {
    const cfg = configRef.current;
    if (!cfg) return;
    const timer = setTimeout(() => {
      void saveMirror(
        configRef.current ?? cfg,
        docFromRecords(recordsRef.current, {
          settings: loadStudySettings(),
          epoch: (configRef.current ?? cfg).epoch,
          epochAt: (configRef.current ?? cfg).epochAt,
          device: cfg.deviceId,
        }),
      );
    }, 800);
    return () => clearTimeout(timer);
  }, [options.records]);

  const createVault = useCallback(
    async (
      input: CreateInput = {},
    ): Promise<ActionResult & { recoveryKey?: string }> => {
      const server = resolveServer(input.url, input.anonKey);
      if (!server.ok) return { ok: false, error: server.error };

      // 统一存成 24 位原始字符，展示时再格式化，避免「格式化两次」出现双横线
      const recoveryKey =
        normalizeRecoveryKey(input.recoveryKey ?? "") ??
        normalizeRecoveryKey(generateRecoveryKey())!;

      try {
        const vaultId = await vaultIdFor(recoveryKey, SAVE_APP_ID);
        const keyCheck = await keyCheckFor(recoveryKey, SAVE_APP_ID);
        const api = new CloudApi({ url: server.url, anonKey: server.anonKey });
        // 先拉一次：能立刻发现「表还没建」「地址写错」「key 无权限」
        await api.pull(vaultId);

        const cfg = newConfig({
          url: server.url,
          anonKey: server.anonKey,
          secret: recoveryKey,
          vaultId,
          keyCheck,
        });
        persistConfig(cfg);
        patch({ phase: "idle", message: null, pending: true, revision: 0 });
        const first = await runSync("manual");
        if (!first.ok) {
          // 第一次就没传上去：不要留下一个「看起来启用了、其实云端什么都没有」的配置
          clearCloudConfig();
          await clearMirror();
          configRef.current = null;
          setState({
            phase: "off",
            config: null,
            message: null,
            revision: 0,
            remoteRecords: 0,
            lastSyncedAt: null,
            pending: false,
          });
          return { ok: false, error: first.error ?? "首次同步失败，请重试" };
        }
        return { ok: true, recoveryKey };
      } catch (err) {
        return { ok: false, error: describeCloudError(err) };
      }
    },
    [persistConfig, patch, runSync],
  );

  const connect = useCallback(
    async (input: ConnectInput): Promise<ActionResult & { added?: number }> => {
      const parsed = parseRecoveryInput(input.text);
      if (!parsed.ok) return { ok: false, error: parsed.error };
      const server = resolveServer(
        parsed.value.url ?? input.url,
        parsed.value.anonKey ?? input.anonKey,
      );
      if (!server.ok) return { ok: false, error: server.error };

      const recoveryKey = parsed.value.recoveryKey;
      try {
        const vaultId = await vaultIdFor(recoveryKey, SAVE_APP_ID);
        const keyCheck = await keyCheckFor(recoveryKey, SAVE_APP_ID);
        const api = new CloudApi({ url: server.url, anonKey: server.anonKey });
        const key = await deriveContentKey(recoveryKey, vaultId);
        const remote = await fetchCloudDoc({ api, vaultId, keyCheck, key });
        if (!remote) {
          return {
            ok: false,
            error:
              "云端没有找到这份存档。请确认恢复密钥是否完整，或先用旧设备同步一次。",
          };
        }

        const localRecords = recordsRef.current;
        const before = new Set(localRecords.map((r) => r.id));
        const added = remote.doc.records.filter(
          (r) => !before.has(r.id),
        ).length;

        // 空设备直接采用云端；本机已有记录时不问不删，先求并集再作为新的一代上传。
        // 「宁多留、不静默丢」——多出来的记录用户可以在存档页恢复快照或清空。
        let merged: CloudDoc;
        if (localRecords.length === 0) {
          merged = remote.doc;
        } else {
          const localDoc = docFromRecords(localRecords, {
            settings: loadStudySettings(),
            epoch: 1,
            epochAt: 0,
            device: defaultDeviceName(),
          });
          merged = mergeAll(localDoc, remote.doc);
          merged = { ...merged, epoch: merged.epoch + 1, epochAt: Date.now() };
        }

        const cfg: CloudConfig = {
          ...newConfig({
            url: server.url,
            anonKey: server.anonKey,
            secret: recoveryKey,
            vaultId,
            keyCheck,
          }),
          epoch: merged.epoch,
          epochAt: merged.epochAt,
          lastRevision: remote.row.revision,
          lastSyncedAt: Date.now(),
        };
        persistConfig(cfg);
        if (merged.settings) applyCloudSettings(merged.settings);
        recordsRef.current = merged.records;
        onApplyRef.current(merged.records);
        patch({
          phase: "idle",
          message: null,
          revision: remote.row.revision,
          remoteRecords: remote.doc.records.length,
          lastSyncedAt: cfg.lastSyncedAt,
          pending: true,
        });
        await runSync("manual");
        return { ok: true, added };
      } catch (err) {
        return { ok: false, error: describeCloudError(err) };
      }
    },
    [applyCloudSettings, persistConfig, patch, runSync],
  );

  const enterAccount = useCallback(
    async (
      account: PasswordAccount,
      secret: string,
      registration: boolean,
    ): Promise<ActionResult> => {
      try {
        const url = `${window.location.origin}/api`;
        // A confirmed registration owns a fresh vault. Its first sync still reads
        // the cloud before writing, but connectivity must not block local setup.
        const remote = registration ? null : await fetchCloudDoc({
          api: new CloudApi({ url, anonKey: "netlify-account-service" }),
          vaultId: account.vaultId,
          keyCheck: account.keyCheck,
          key: await deriveContentKey(secret, account.vaultId),
        });
        const previous = loadCloudConfig();
        const sameAccount = previous?.kind === "account" && previous.accountUserId === account.id;
        // An administrator may replace a vault for the same authenticated account.
        // Keep this device's active records when the account itself has not changed.
        const workspace = switchAccountWorkspace(sameAccount ? previous.vaultId : account.vaultId, registration);
        configRef.current = null;
        await clearMirror();
        const settings =
          remote && !workspace.cached && remote.doc.settings
            ? remote.doc.settings
            : loadStudySettings();
        const local = docFromRecords(workspace.records, {
          epoch: workspace.cached ? workspace.epoch : (remote?.doc.epoch ?? 1),
          epochAt: workspace.cached
            ? workspace.epochAt
            : (remote?.doc.epochAt ?? 0),
          device: defaultDeviceName(),
          settings,
        });
        const merged = remote ? mergeDocs(local, remote.doc) : local;
        const cfg: CloudConfig = {
          ...newConfig({
            url,
            anonKey: "netlify-account-service",
            secret,
            vaultId: account.vaultId,
            keyCheck: account.keyCheck,
          }),
          kind: "account",
          accountUserId: account.id,
          epoch: merged.epoch,
          epochAt: merged.epochAt,
          lastRevision: remote?.row.revision ?? 0,
        };
        persistConfig(cfg);
        if (merged.settings) applyCloudSettings(merged.settings);
        recordsRef.current = merged.records;
        onApplyRef.current(merged.records);
        saveToStorage(merged.records);
        options.onWorkspaceChange?.();
        patch({
          config: cfg,
          phase: "idle",
          message: null,
          pending: true,
          revision: cfg.lastRevision,
        });
        if (registration) {
          void runSync("manual");
          return { ok: true };
        }
        const result = await runSync("manual");
        // The account is usable offline once its local workspace is saved; pending sync remains visible.
        if (!result.ok)
          notifyRef.current("已登录，当前进度保存在本机，联网后继续同步");
        return { ok: true };
      } catch (e) {
        return {
          ok: false,
          error:
            e instanceof Error ? e.message : "登录存档恢复失败，原有进度已保留",
        };
      }
    },
    [applyCloudSettings, persistConfig, patch, runSync, options.onWorkspaceChange],
  );
  const leaveAccount = useCallback(async () => {
    const workspace = switchAccountWorkspace(null);
    configRef.current = null;
    clearCloudConfig();
    await clearMirror();
    recordsRef.current = workspace.records;
    onApplyRef.current(workspace.records);
    saveToStorage(workspace.records);
    options.onWorkspaceChange?.();
    setState({
      phase: "off",
      config: null,
      message: null,
      revision: 0,
      remoteRecords: 0,
      lastSyncedAt: null,
      pending: false,
    });
  }, [options.onWorkspaceChange]);

  const syncNow = useCallback(async () => {
    await runSync("manual");
  }, [runSync]);

  const syncOnOpen = useCallback(async (afterReconnect = false) => {
    const cfg = configRef.current;
    if (!cfg || busyRef.current || debounceRef.current !== null ||
        !retryableRef.current || !navigator.onLine || document.visibilityState !== "visible") return;

    const now = Date.now();
    const recent = (timestamp: number | null) =>
      timestamp !== null && now >= timestamp && now - timestamp < SYNC_FRESH_MS;
    const last = lastAttemptRef.current;
    if (recent(cfg.lastSyncedAt)) return;
    if (last?.vaultId === cfg.vaultId && recent(last.at) && !(afterReconnect && last.networkFailed)) return;
    await runSync("open");
  }, [runSync]);

  const disconnect = useCallback(async () => {
    clearCloudConfig();
    await clearMirror();
    configRef.current = null;
    setState({
      phase: "off",
      config: null,
      message: null,
      revision: 0,
      remoteRecords: 0,
      lastSyncedAt: null,
      pending: false,
    });
  }, []);

  const overwriteCloudWithLocal =
    useCallback(async (): Promise<ActionResult> => {
      const cfg = configRef.current;
      if (!cfg) return { ok: false, error: "尚未启用云端存档" };
      const now = Date.now();
      persistConfig({ ...cfg, epoch: cfg.epoch + 1, epochAt: now, pendingUpload: true });
      patch({ pending: true });
      await runSync("manual");
      return { ok: true };
    }, [patch, persistConfig, runSync]);

  const replaceLocalWithCloud = useCallback(async (): Promise<ActionResult> => {
    const cfg = configRef.current;
    if (!cfg) return { ok: false, error: "尚未启用云端存档" };
    try {
      const key = await deriveContentKey(cfg.secret, cfg.vaultId);
      const api = new CloudApi({ url: cfg.url, anonKey: cfg.anonKey });
      const remote = await fetchCloudDoc({
        api,
        vaultId: cfg.vaultId,
        keyCheck: cfg.keyCheck,
        key,
      });
      if (!remote) return { ok: false, error: "云端没有存档" };
      recordsRef.current = remote.doc.records;
      onReplaceLocalRef.current(remote.doc.records);
      if (remote.doc.settings) applyCloudSettings(remote.doc.settings);
      // 让这次「以云端为准」在合并中胜出，同时把云端内容原样留下
      persistConfig({ ...cfg, epoch: cfg.epoch + 1, epochAt: Date.now(), pendingUpload: true });
      patch({ pending: true });
      await runSync("manual");
      return { ok: true };
    } catch (err) {
      return { ok: false, error: describeCloudError(err) };
    }
  }, [applyCloudSettings, patch, persistConfig, runSync]);

  return {
    state,
    actions: {
      createVault,
      connect,
      syncNow,
      syncOnOpen,
      disconnect,
      enterAccount,
      leaveAccount,
      overwriteCloudWithLocal,
      replaceLocalWithCloud,
      dismissMessage: () => patch({ message: null }),
    },
  };
}
