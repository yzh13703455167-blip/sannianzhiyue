/**
 * 同步配置的本地持久化 + 本机镜像。
 *
 * 配置里含恢复密钥，所以它和进度一样只存在这台设备上；
 * 云端只保存密钥的哈希派生值（vaultId / keyCheck）。
 */

import { STORAGE_KEY } from "../../config/variant";
import type { CloudDoc } from "./doc";
import { idbDelete, idbGet, idbSet } from "./idb";

export const CLOUD_CONFIG_KEY = `${STORAGE_KEY}/cloud-config`;
const MIRROR_FALLBACK_KEY = `${STORAGE_KEY}/cloud-mirror`;
const MIRROR_IDB_KEY = "state";

export interface CloudConfig {
  kind?: "account";
  accountUserId?: string;
  version: 1;
  /** Supabase 项目地址 */
  url: string;
  anonKey: string;
  /** 由恢复密钥派生，数据库主键 */
  vaultId: string;
  /** 明文校验值 */
  keyCheck: string;
  /** 恢复密钥（规范化后的 24 位），只存在本机 */
  secret: string;
  deviceId: string;
  deviceName: string;
  /** 整份替换的代数 */
  epoch: number;
  epochAt: number;
  /** 本机已知的云端版本号 */
  lastRevision: number;
  lastSyncedAt: number | null;
  /** 本机有已保存、待上传的改动，刷新后仍可重试。 */
  pendingUpload?: boolean;
  createdAt: number;
}

export interface CloudMirror {
  version: 1;
  config: CloudConfig;
  doc: CloudDoc;
  savedAt: number;
}

function safeStorage(storage?: Storage): Storage | undefined {
  if (storage) return storage;
  try {
    if (typeof window === "undefined" || !window.localStorage) return undefined;
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function nonEmpty(value: unknown, max = 4096): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

export function isCloudConfig(value: unknown): value is CloudConfig {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return false;
  const c = value as Record<string, unknown>;
  return (
    c.version === 1 &&
    nonEmpty(c.url) &&
    nonEmpty(c.anonKey) &&
    nonEmpty(c.vaultId, 128) &&
    nonEmpty(c.keyCheck, 128) &&
    nonEmpty(c.secret, 128) &&
    nonEmpty(c.deviceId, 128) &&
    nonEmpty(c.deviceName, 128) &&
    isFiniteNumber(c.epoch) &&
    isFiniteNumber(c.epochAt) &&
    isFiniteNumber(c.lastRevision) &&
    isFiniteNumber(c.createdAt) &&
    (c.pendingUpload === undefined || typeof c.pendingUpload === "boolean") &&
    (c.lastSyncedAt === null || isFiniteNumber(c.lastSyncedAt))
  );
}

export function loadCloudConfig(storage?: Storage): CloudConfig | null {
  const store = safeStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(CLOUD_CONFIG_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isCloudConfig(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCloudConfig(
  config: CloudConfig,
  storage?: Storage,
): boolean {
  const store = safeStorage(storage);
  if (!store) return false;
  try {
    store.setItem(CLOUD_CONFIG_KEY, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

export function clearCloudConfig(storage?: Storage): void {
  const store = safeStorage(storage);
  try {
    store?.removeItem(CLOUD_CONFIG_KEY);
  } catch {
    /* ignore */
  }
}

/** 本机是否真的存在存档（区分「从没存过」和「存了一个空进度」） */
export function hasLocalSave(storage?: Storage): boolean {
  const store = safeStorage(storage);
  if (!store) return false;
  try {
    return store.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function randomId(prefix: string): string {
  const bytes = new Uint8Array(8);
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.getRandomValues === "function"
  ) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1)
      bytes[i] = Math.floor(Math.random() * 256);
  }
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return `${prefix}-${hex}`;
}

export function defaultDeviceName(): string {
  if (typeof navigator === "undefined") return "本机";
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Macintosh|Mac OS X/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  return "本机";
}

// ───────────────────────────── 本机镜像 ─────────────────────────────

/**
 * 镜像 = 配置 + 当前文档，存 IndexedDB，localStorage 只做兜底。
 * 作用：localStorage 被清空时，下次打开能自动恢复（不需要用户重新输入密钥）。
 */
let lastMirrorSignature = "";

export async function saveMirror(
  config: CloudConfig,
  doc: CloudDoc,
): Promise<void> {
  // 记录没变就不重复写：IndexedDB 虽快，但每次把上万条记录序列化一遍没必要
  const signature = `${config.vaultId}:${doc.epoch}:${doc.records.length}:${
    doc.records[doc.records.length - 1]?.id ?? ""
  }:${config.lastSyncedAt ?? 0}:${config.lastRevision}`;
  if (signature === lastMirrorSignature) return;
  lastMirrorSignature = signature;

  const mirror: CloudMirror = { version: 1, config, doc, savedAt: Date.now() };
  try {
    await idbSet(MIRROR_IDB_KEY, mirror);
  } catch {
    /* IndexedDB 不可用时走下面的兜底 */
  }
  try {
    // localStorage 里只留配置和一份空文档当「路标」，绝不复制整份记录 ——
    // 否则会和正式存档、自动快照抢那 5MB 配额，反而把正经存档挤掉。
    const pointer: CloudMirror = {
      version: 1,
      config,
      doc: {
        schema: 1,
        epoch: config.epoch,
        epochAt: config.epochAt,
        updatedAt: Date.now(),
        device: config.deviceId,
        records: [],
      },
      savedAt: Date.now(),
    };
    safeStorage()?.setItem(MIRROR_FALLBACK_KEY, JSON.stringify(pointer));
  } catch {
    /* ignore */
  }
}

export async function loadMirror(): Promise<CloudMirror | null> {
  try {
    const fromIdb = await idbGet<CloudMirror>(MIRROR_IDB_KEY);
    if (fromIdb && fromIdb.version === 1 && isCloudConfig(fromIdb.config))
      return fromIdb;
  } catch {
    /* 继续尝试兜底 */
  }
  try {
    const raw = safeStorage()?.getItem(MIRROR_FALLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CloudMirror;
    if (parsed?.version === 1 && isCloudConfig(parsed.config)) {
      // localStorage 兜底只有路标，没有记录；拿回配置后可按需从云端拉取
      if (!parsed.doc || !Array.isArray(parsed.doc.records)) {
        return {
          ...parsed,
          doc: {
            schema: 1,
            epoch: parsed.config.epoch,
            epochAt: parsed.config.epochAt,
            updatedAt: parsed.savedAt,
            device: parsed.config.deviceId,
            records: [],
          },
        };
      }
      return parsed;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export async function clearMirror(): Promise<void> {
  lastMirrorSignature = "";
  try {
    await idbDelete(MIRROR_IDB_KEY);
  } catch {
    /* ignore */
  }
  try {
    safeStorage()?.removeItem(MIRROR_FALLBACK_KEY);
  } catch {
    /* ignore */
  }
}
