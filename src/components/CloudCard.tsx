import { useCallback, useMemo, useState } from "react";
import {
  buildRecoveryPack,
  formatRecoveryKey,
  normalizeRecoveryKey,
} from "../domain/cloud/crypto";
import { SETUP_SQL } from "../domain/cloud/schema";
import {
  DEFAULT_SERVER,
  HAS_DEFAULT_SERVER,
  type CloudActions,
  type CloudSnapshot,
} from "../hooks/useCloudSync";

interface Props {
  state: CloudSnapshot;
  actions: CloudActions;
}

type Mode = "idle" | "setup" | "restore";

const PHASE_LABEL: Record<CloudSnapshot["phase"], string> = {
  off: "未启用",
  idle: "等待同步",
  syncing: "同步中…",
  synced: "已同步",
  offline: "离线（已存本机）",
  error: "同步出错",
};

function timeText(ts: number | null): string {
  if (!ts) return "还没有同步过";
  const d = new Date(ts);
  const p = (n: number) => `${n}`.padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function CloudCard({ state, actions }: Props) {
  const [mode, setMode] = useState<Mode>("idle");
  const [url, setUrl] = useState(DEFAULT_SERVER.url);
  const [anonKey, setAnonKey] = useState(DEFAULT_SERVER.anonKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [restoreText, setRestoreText] = useState("");
  const [restoreUrl, setRestoreUrl] = useState(DEFAULT_SERVER.url);
  const [restoreAnon, setRestoreAnon] = useState(DEFAULT_SERVER.anonKey);
  const [advanced, setAdvanced] = useState(false);
  const [confirming, setConfirming] = useState<
    "none" | "push" | "pull" | "disconnect"
  >("none");

  const config = state.config;
  const enabled = config !== null;

  const recoveryKey = useMemo(
    () =>
      config
        ? formatRecoveryKey(
            normalizeRecoveryKey(config.secret) ?? config.secret,
          )
        : null,
    [config],
  );

  const handleCreate = useCallback(async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await actions.createVault({
        url: url.trim() || undefined,
        anonKey: anonKey.trim() || undefined,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setNewKey(result.recoveryKey ?? null);
      setConfirmed(false);
      setMode("idle");
    } finally {
      setBusy(false);
    }
  }, [actions, url, anonKey]);

  const handleConnect = useCallback(async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await actions.connect({
        text: restoreText,
        url: restoreUrl.trim() || undefined,
        anonKey: restoreAnon.trim() || undefined,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setRestoreText("");
      setMode("idle");
      setNotice(
        result.added && result.added > 0
          ? `已连接云端，并从云端补回 ${result.added} 条记录。`
          : "已连接云端，本机进度与云端一致。",
      );
    } finally {
      setBusy(false);
    }
  }, [actions, restoreText, restoreUrl, restoreAnon]);

  const handleCopyKey = useCallback(async () => {
    if (!recoveryKey) return;
    const ok = await copyText(recoveryKey);
    setNotice(
      ok
        ? "恢复密钥已复制，请存到备忘录 / iCloud 钥匙串。"
        : "复制失败，请长按上面的密钥手动复制。",
    );
  }, [recoveryKey]);

  const handleCopyPack = useCallback(async () => {
    if (!config) return;
    const ok = await copyText(
      buildRecoveryPack(config.url, config.secret, config.anonKey),
    );
    setNotice(
      ok
        ? "恢复包已复制（含服务地址）。换设备时粘贴到「用恢复密钥恢复」即可。"
        : "复制失败，请手动复制。",
    );
  }, [config]);

  const handleCopySql = useCallback(async () => {
    const ok = await copyText(SETUP_SQL);
    setNotice(
      ok
        ? "建表脚本已复制，去 Supabase → SQL Editor 粘贴运行。"
        : "复制失败，请打开项目里的 supabase/schema.sql。",
    );
  }, []);

  const handleSyncNow = useCallback(async () => {
    setError(null);
    await actions.syncNow();
  }, [actions]);

  const handleOverwriteLocal = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await actions.replaceLocalWithCloud();
      if (!result.ok) setError(result.error);
      else setNotice("已用云端存档覆盖本机。");
    } finally {
      setBusy(false);
      setConfirming("none");
    }
  }, [actions]);

  const handleOverwriteCloud = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await actions.overwriteCloudWithLocal();
      if (!result.ok) setError(result.error);
      else setNotice("已把本机存档推送到云端（其它设备下次同步会合并）。");
    } finally {
      setBusy(false);
      setConfirming("none");
    }
  }, [actions]);

  const handleDisconnect = useCallback(async () => {
    await actions.disconnect();
    setConfirming("none");
    setAdvanced(false);
    setNotice("已断开云端同步。云端那份存档还在，随时可以用恢复密钥重新连上。");
  }, [actions]);

  return (
    <section className="panel panel--cloud" data-cloud="panel">
      <h2 className="panel__title">云端存档 · 自动同步</h2>

      {!enabled && mode === "idle" && (
        <>
          <p className="panel__note">
            <b>上传前就加密</b>
            ，云端只有密文。手机和电脑用同一个恢复密钥就是同一份存档。
          </p>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setMode("setup")}
            >
              启用云端存档
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setMode("restore")}
            >
              用恢复密钥恢复
            </button>
          </div>
        </>
      )}

      {!enabled && mode === "setup" && (
        <>
          <p className="panel__note">
            {HAS_DEFAULT_SERVER
              ? "已准备好云端服务。启用后会自动备份修炼记录、分类、目标和约定。"
              : "请在高级服务配置中填写自建服务地址。"}
          </p>
          <details className="study-manage" open={!HAS_DEFAULT_SERVER}>
            <summary>高级：自建服务配置</summary>
            <p className="panel__note">
              第一次设置大约 3 分钟：建一个 Supabase 免费项目 → 运行一次建表脚本
              → 把地址和 anon key 填进来。
            </p>
            <ol className="cloud-steps">
              <li>
                打开 <b>supabase.com</b> 新建项目（免费额度足够）。
              </li>
              <li>
                进入 <b>SQL Editor</b>，粘贴建表脚本并运行。
                <button
                  type="button"
                  className="btn btn--small cloud-inline-btn"
                  onClick={handleCopySql}
                >
                  复制建表脚本
                </button>
              </li>
              <li>
                进入 <b>Settings → API Keys</b>（或右上角 <b>Connect</b>），复制
                Project URL 与<b>Publishable key</b>（旧项目里叫 anon public
                key），填到下面。
              </li>
            </ol>

            <label className="cloud-field">
              <span className="field__label">Project URL</span>
              <input
                className="cloud-input cloud-input--url"
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="https://xxxx.supabase.co"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>
            <label className="cloud-field">
              <span className="field__label">
                Publishable key（旧版叫 anon public key）
              </span>
              <textarea
                className="cloud-input cloud-input--key"
                rows={2}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="sb_publishable_… 或旧版 eyJhbGci…（不是 sb_secret_ / service_role）"
                value={anonKey}
                onChange={(e) => setAnonKey(e.target.value)}
              />
            </label>
            {HAS_DEFAULT_SERVER && (
              <p className="panel__note">
                当前构建已内置服务地址，上面留空即可。
              </p>
            )}
          </details>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={() => void handleCreate()}
            >
              {busy ? "正在连接…" : "生成恢复密钥并启用"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setMode("idle")}
              disabled={busy}
            >
              取消
            </button>
          </div>
        </>
      )}

      {newKey && (
        <div className="cloud-keybox">
          <p className="cloud-keybox__title">
            这是你的恢复密钥（只显示这一次也可以之后再看）
          </p>
          <code className="cloud-key" data-cloud="new-key">
            {formatRecoveryKey(newKey)}
          </code>
          <p className="cloud-keybox__hint">
            换手机、清数据、重装都靠它。请立刻复制保存到备忘录或 iCloud 钥匙串。
            <b>丢了它，云端存档就再也解不开。</b>
          </p>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn--small"
              onClick={() => void handleCopyKey()}
            >
              复制密钥
            </button>
            <button
              type="button"
              className="btn btn--small"
              onClick={() => void handleCopyPack()}
            >
              复制恢复包
            </button>
          </div>
          <label className="cloud-check">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>我已把恢复密钥保存到别处</span>
          </label>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn--primary"
              disabled={!confirmed}
              onClick={() => setNewKey(null)}
            >
              完成
            </button>
          </div>
        </div>
      )}

      {!enabled && mode === "restore" && (
        <>
          <p className="panel__note">
            在新设备上粘贴恢复密钥（或旧设备复制的「恢复包」）。恢复会与云端合并，
            <b>不会删掉本机已有的记录</b>。
          </p>
          <label className="cloud-field">
            <span className="field__label">恢复密钥 / 恢复包</span>
            <textarea
              className="cloud-input cloud-input--restore"
              rows={3}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX 或 RC1|https://xxxx.supabase.co|XXXX-…"
              value={restoreText}
              onChange={(e) => setRestoreText(e.target.value)}
            />
          </label>
          {!restoreText.trim().startsWith("RC1|") && (
            <details className="study-manage" open={!HAS_DEFAULT_SERVER}>
              <summary>高级：自建服务地址</summary>
              <label className="cloud-field">
                <span className="field__label">
                  Project URL（恢复包里没有时才需要）
                </span>
                <input
                  className="cloud-input cloud-input--url"
                  type="url"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="https://xxxx.supabase.co"
                  value={restoreUrl}
                  onChange={(e) => setRestoreUrl(e.target.value)}
                />
              </label>
              <label className="cloud-field">
                <span className="field__label">
                  Publishable key（旧版叫 anon public key）
                </span>
                <textarea
                  className="cloud-input cloud-input--key"
                  rows={2}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={restoreAnon}
                  onChange={(e) => setRestoreAnon(e.target.value)}
                />
              </label>
            </details>
          )}
          <div className="btn-row">
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy || restoreText.trim().length === 0}
              onClick={() => void handleConnect()}
            >
              {busy ? "正在恢复…" : "连接并恢复"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setMode("idle")}
              disabled={busy}
            >
              取消
            </button>
          </div>
        </>
      )}

      {enabled && (
        <>
          <div
            className="cloud-status"
            data-cloud="status"
            data-phase={state.phase}
          >
            <span
              className={`cloud-dot cloud-dot--${state.phase}`}
              aria-hidden="true"
            />
            <b className="cloud-status__label">{PHASE_LABEL[state.phase]}</b>
            {state.message && (
              <span className="cloud-status__msg">{state.message}</span>
            )}
          </div>

          <dl className="kv cloud-kv">
            <div className="kv__row">
              <dt>上次同步</dt>
              <dd className="kv__muted">
                {timeText(state.lastSyncedAt ?? config.lastSyncedAt)}
              </dd>
            </div>
            <div className="kv__row">
              <dt>云端版本</dt>
              <dd className="kv__muted">
                v{state.revision || config.lastRevision}
              </dd>
            </div>
            <div className="kv__row">
              <dt>云端记录</dt>
              <dd className="kv__muted">{state.remoteRecords} 条</dd>
            </div>
            <div className="kv__row">
              <dt>本机设备</dt>
              <dd className="kv__muted">
                {config.deviceName} · {config.deviceId.slice(-6)}
              </dd>
            </div>
          </dl>

          {state.pending && state.phase !== "syncing" && (
            <p className="panel__note">本机有改动待上传。可以点「立即同步」。</p>
          )}

          <div className="btn-row">
            <button
              type="button"
              className="btn btn--primary"
              disabled={state.phase === "syncing"}
              onClick={() => void handleSyncNow()}
            >
              立即同步
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void handleCopyKey()}
            >
              复制恢复密钥
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void handleCopyPack()}
            >
              复制恢复包
            </button>
          </div>

          <div className="cloud-keyline">
            恢复密钥：
            <code className="cloud-key cloud-key--inline">{recoveryKey}</code>
          </div>

          <button
            type="button"
            className="cloud-advanced-toggle"
            onClick={() => setAdvanced((v) => !v)}
          >
            {advanced ? "收起高级选项" : "高级选项（覆盖 / 断开）"}
          </button>

          {advanced && (
            <div className="cloud-advanced">
              {confirming === "none" && (
                <>
                  <button
                    type="button"
                    className="btn btn--small"
                    onClick={() => setConfirming("pull")}
                  >
                    用云端覆盖本机
                  </button>
                  <button
                    type="button"
                    className="btn btn--small"
                    onClick={() => setConfirming("push")}
                  >
                    以本机为准覆盖云端
                  </button>
                  <button
                    type="button"
                    className="btn btn--small"
                    onClick={() => setConfirming("disconnect")}
                  >
                    断开同步
                  </button>
                </>
              )}

              {confirming === "pull" && (
                <div className="cloud-confirm">
                  <p>会用云端那份替换本机全部记录（本机会先留快照）。确定？</p>
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn--small btn--danger"
                      disabled={busy}
                      onClick={() => void handleOverwriteLocal()}
                    >
                      确认覆盖本机
                    </button>
                    <button
                      type="button"
                      className="btn btn--small"
                      onClick={() => setConfirming("none")}
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}

              {confirming === "push" && (
                <div className="cloud-confirm">
                  <p>
                    会以本机为准生成新版本，其它设备下次同步会向它合并。确定？
                  </p>
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn--small btn--danger"
                      disabled={busy}
                      onClick={() => void handleOverwriteCloud()}
                    >
                      确认覆盖云端
                    </button>
                    <button
                      type="button"
                      className="btn btn--small"
                      onClick={() => setConfirming("none")}
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}

              {confirming === "disconnect" && (
                <div className="cloud-confirm">
                  <p>
                    只是停止同步，云端那份不会删。断开后本机不再保存恢复密钥 ——
                    <b>请先确认上方的恢复密钥已经备份</b>
                    ，否则之后无法再解开云端存档。
                  </p>
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn--small btn--danger"
                      onClick={() => void handleDisconnect()}
                    >
                      确认断开
                    </button>
                    <button
                      type="button"
                      className="btn btn--small"
                      onClick={() => setConfirming("none")}
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {error && (
        <p className="cloud-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p className="cloud-notice">{notice}</p>}
    </section>
  );
}
