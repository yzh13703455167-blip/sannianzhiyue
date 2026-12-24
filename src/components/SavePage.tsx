import { AccountCard } from "./AccountCard";
import type { PasswordAccountControl } from "../hooks/usePasswordAccount";
import { saveStudySettings } from "../domain/studySettings";
import { useStudySettings } from "../hooks/useStudySettings";
import { levelForExp, isAscended } from "../domain/realm";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatRealmPath } from "../domain/realm";
import type { TrainRecord } from "../domain/records";
import { computeTotals } from "../domain/stats";
import { importFromText, serializeSave } from "../domain/storage";
import {
  SNAPSHOT_REASON_LABEL,
  getLastExportedAt,
  markExported,
  type Snapshot,
} from "../domain/backup";
import {
  clearCorruptBackup,
  getCorruptBackup,
  salvageCorruptBackup,
  type SalvageResult,
} from "../domain/recovery";
import { CloudCard } from "./CloudCard";
import type { CloudActions, CloudSnapshot } from "../hooks/useCloudSync";

interface Props {
  passwordAccount: PasswordAccountControl;
  /** 左上角的藏书阁返回按钮（由 App 注入） */
  corner: ReactNode;
  records: TrainRecord[];
  onReplace: (records: TrainRecord[], message?: string) => void;
  onReset: () => void;
  snapshots: Snapshot[];
  onRestoreSnapshot: (id: string) => boolean;
  cloud: { state: CloudSnapshot; actions: CloudActions };
}

type Status =
  | { kind: "idle" }
  | { kind: "ok"; message: string; warnings: string[] }
  | { kind: "error"; message: string; errors: string[] };

function stamp(d: Date): string {
  const p = (n: number) => `${n}`.padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function readable(at: number): string {
  const d = new Date(at);
  const p = (n: number) => `${n}`.padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 当前页面所在的「库」——换地址就是换库，用于排查进度对不上的问题 */
function currentOrigin(): string {
  if (typeof window === "undefined") return "未知";
  return window.location.origin + window.location.pathname;
}

/** 当前运行的应用构建时间 —— 用来确认手机是否已经更新到最新版 */
function buildLabel(): string {
  try {
    const d = new Date(__BUILD_ID__);
    if (Number.isNaN(d.getTime())) return "未知";
    const p = (n: number) => `${n}`.padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch {
    return "未知";
  }
}

/** 显示诊断：把真实视口相关的数字摆出来，用于排查 iOS 家屏模式的窗口高度问题 */
function ViewportDiag() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    window.addEventListener("resize", bump);
    window.visualViewport?.addEventListener("resize", bump);
    return () => {
      window.removeEventListener("resize", bump);
      window.visualViewport?.removeEventListener("resize", bump);
    };
  }, []);

  // 用探针读安全区，顺便触发 tick 依赖
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;left:-9999px;top:0;width:0;height:0;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)";
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const safeTop = cs.paddingTop;
  const safeBottom = cs.paddingBottom;
  probe.remove();

  const vv = window.visualViewport;
  const appEl = document.querySelector(".app");
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

  return (
    <section className="panel">
      <h2 className="panel__title">显示诊断</h2>
      <p className="diag">
        inner {Math.round(window.innerHeight)} · client{" "}
        {document.documentElement.clientHeight} · vv{" "}
        {Math.round(vv?.height ?? 0)} · screen {window.screen.height} · app{" "}
        {Math.round(appEl?.getBoundingClientRect().height ?? 0)} · dpr{" "}
        {window.devicePixelRatio} · {standalone ? "家屏模式" : "浏览器"}
      </p>
      <p className="diag">
        安全区 {safeTop} / {safeBottom} · 视口偏移{" "}
        {Math.round(vv?.offsetTop ?? 0)} ·{" "}
        {document.documentElement.style.getPropertyValue("--app-h") || "未设置"}
      </p>
      <p className="panel__note">
        排查用：如果 inner / client / screen
        互相对不上，说明是系统给的家屏窗口高度不对，网页这边补不了。
      </p>
      <button
        type="button"
        className="btn btn--small"
        onClick={() => setTick((t) => t + 1)}
      >
        重新测量{tick > 0 ? `（第 ${tick} 次）` : ""}
      </button>
    </section>
  );
}

export function SavePage({
  corner,
  records,
  onReplace,
  onReset,
  snapshots,
  onRestoreSnapshot,
  cloud,
  passwordAccount,
}: Props) {
  const { settings } = useStudySettings();
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [pastedText, setPastedText] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [corruptRaw, setCorruptRaw] = useState<string | null>(() =>
    getCorruptBackup(),
  );
  const [salvage, setSalvage] = useState<SalvageResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const backupRef = useRef<HTMLTextAreaElement>(null);

  const summary = useMemo(() => {
    const totals = computeTotals(records);
    const level = levelForExp(totals.exp);
    return {
      count: records.length,
      exp: totals.exp,
      realm: formatRealmPath(level),
      ascended: isAscended(totals.exp),
    };
  }, [records]);

  const exportText = useMemo(() => serializeSave(records), [records, settings]);
  // status 变化时重新读取，保证刚备份完就能看到新时间
  const lastExportedAt = useMemo(() => getLastExportedAt(), [status]);
  const fileName = `修炼存档-${stamp(new Date())}.json`;

  const finishExport = (message: string, warnings: string[] = []) => {
    markExported();
    setStatus({ kind: "ok", message, warnings });
  };

  /**
   * 一键备份到 iCloud 云盘。
   * iOS Safari 会弹出系统分享面板，选「存储到文件」→ iCloud 云盘即可，
   * 之后 iCloud 会自动把它同步到你的其它苹果设备。
   */
  const handleShare = async () => {
    const file = new File([exportText], fileName, { type: "application/json" });
    const nav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
    };
    if (typeof nav.share !== "function" || !nav.canShare?.({ files: [file] })) {
      setStatus({
        kind: "error",
        message:
          "当前环境不支持系统分享（通常是因为网址不是 https）。请用下面的「下载存档文件」，或在 Safari 里用 https 打开。",
        errors: [],
      });
      return;
    }
    try {
      await nav.share({ files: [file], title: "修炼存档" });
      finishExport(
        "已交给系统分享面板。选「存储到文件」→ iCloud 云盘，以后换手机也能找回来。",
      );
    } catch (err) {
      const message =
        (err as Error)?.name === "AbortError"
          ? "已取消分享。"
          : "分享失败，请改用「下载存档文件」。";
      setStatus({
        kind: message === "已取消分享。" ? "ok" : "error",
        message,
        errors: [],
      } as Status);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([exportText], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    finishExport(
      "已生成存档文件，请在系统弹窗中选择「存储到文件」→ iCloud 云盘。",
    );
  };

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(exportText);
        finishExport("存档 JSON 已复制到剪贴板，可以粘贴到备忘录里长期保存。");
        return;
      }
      throw new Error("clipboard unavailable");
    } catch {
      backupRef.current?.focus();
      backupRef.current?.select();
      setStatus({
        kind: "ok",
        message: "当前环境不支持自动复制，已选中下方文本框，请手动复制。",
        warnings: [],
      });
    }
  };

  const applyText = (text: string) => {
    const result = importFromText(text);
    if (!result.ok) {
      setStatus({
        kind: "error",
        message: `导入失败，已保留原有进度（共 ${result.errors.length} 处问题）。`,
        errors: result.errors.slice(0, 8),
      });
      return;
    }
    onReplace(result.records, "存档导入成功，进度已恢复。");
    if (result.settings) saveStudySettings(result.settings);
    setStatus({
      kind: "ok",
      message: `导入成功：共 ${result.records.length} 条记录已恢复。`,
      warnings: result.warnings,
    });
    setPastedText("");
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => applyText(String(reader.result ?? ""));
    reader.onerror = () =>
      setStatus({
        kind: "error",
        message: "读取文件失败，请重试。",
        errors: [],
      });
    reader.readAsText(file);
  };

  return (
    <div className="page page--save">
      {corner}

      <header className="page-head">
        <h1 className="page-head__title">藏书阁</h1>
        <p className="page-head__sub">账号、存档、备份与恢复</p>
      </header>

      <AccountCard control={passwordAccount} cloud={cloud} />
      {cloud.state.config?.kind !== "account" && (
        <details className="study-manage">
          <summary>高级：旧版恢复密钥存档</summary>
          <CloudCard state={cloud.state} actions={cloud.actions} />
        </details>
      )}

      <section className="panel panel--safety">
        <h2 className="panel__title">备份到 iCloud 云盘</h2>
        <p className="panel__note">
          点一下弹出系统分享面板，选 <b>存储到文件 → iCloud 云盘</b>
          ，换手机、误删都能靠它恢复。
        </p>
        <div className="btn-row">
          <button
            type="button"
            className="btn btn--primary btn--big"
            onClick={handleShare}
          >
            备份到 iCloud 云盘
          </button>
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={handleDownload}>
            下载存档文件
          </button>
          <button type="button" className="btn" onClick={handleCopy}>
            复制到剪贴板
          </button>
        </div>
        <p className="panel__note">
          上次备份：{lastExportedAt ? readable(lastExportedAt) : "还没有备份过"}
        </p>
        {/* 只给「复制 / 下载」用，不把一大段 JSON 摊在页面上 */}
        <textarea
          ref={backupRef}
          className="save-textarea save-textarea--export"
          readOnly
          value={exportText}
          rows={1}
          aria-label="存档 JSON"
          tabIndex={-1}
          aria-hidden="true"
          onFocus={(e) => e.currentTarget.select()}
        />
      </section>

      {status.kind !== "idle" && (
        <section className={`status status--${status.kind}`}>
          <p className="status__message">{status.message}</p>
          {status.kind === "error" && status.errors.length > 0 && (
            <ul className="status__list">
              {status.errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          )}
          {status.kind === "ok" && status.warnings.length > 0 && (
            <ul className="status__list">
              {status.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {corruptRaw && (
        <section className="panel panel--danger">
          <h2 className="panel__title">数据抢救</h2>
          <p className="panel__note">
            检测到一份<b>没能正常载入的旧存档</b>
            ，应用已经自动把原始内容留了一份副本。
            可以尝试「尽力抢救」：逐条检查，能用的记录全部留下，救不回的那几条会告诉你原因。
            <br />
            抢救时经验会<b>按单词数量重新计算</b>
            ，不采信存档里写的数值，所以它不会被用来刷进度。
          </p>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setSalvage(salvageCorruptBackup())}
            >
              尽力抢救
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                void navigator.clipboard?.writeText(corruptRaw).catch(() => {});
                setStatus({
                  kind: "ok",
                  message: "原始内容已复制。可以把它发给开发者排查。",
                  warnings: [],
                });
              }}
            >
              复制原始内容
            </button>
          </div>

          {salvage && (
            <div className="salvage">
              <p className="salvage__summary">
                救回 <b>{salvage.kept}</b> 条，丢弃 {salvage.dropped} 条
              </p>
              {salvage.notes.length > 0 && (
                <ul className="status__list">
                  {salvage.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              )}
              {salvage.kept > 0 && (
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => {
                      onReplace(
                        salvage.records,
                        `已抢救恢复 ${salvage.kept} 条记录。`,
                      );
                      setStatus({
                        kind: "ok",
                        message: `抢救完成：${salvage.kept} 条记录已恢复${salvage.dropped > 0 ? `，${salvage.dropped} 条无法恢复` : ""}。建议立刻导出一份新备份。`,
                        warnings: [],
                      });
                      setSalvage(null);
                      setCorruptRaw(null);
                    }}
                  >
                    用这些记录替换当前进度
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="btn-row">
            <button
              type="button"
              className="btn btn--small"
              onClick={() => {
                clearCorruptBackup();
                setCorruptRaw(null);
                setSalvage(null);
                setStatus({
                  kind: "ok",
                  message: "已丢弃那份损坏副本。",
                  warnings: [],
                });
              }}
            >
              丢弃这份副本
            </button>
          </div>
        </section>
      )}

      <section className="panel">
        <h2 className="panel__title">自动快照</h2>
        <p className="panel__note">
          每天自动存一份，误操作时可以回到之前的时间点。
        </p>
        {snapshots.length === 0 ? (
          <p className="empty">还没有快照。开始记录后会自动生成。</p>
        ) : (
          <ul className="snapshots">
            {snapshots.map((snap) => (
              <li className="snapshots__item" key={snap.id}>
                <div className="snapshots__info">
                  <span className="snapshots__time">{readable(snap.at)}</span>
                  <span className="snapshots__meta">
                    {SNAPSHOT_REASON_LABEL[snap.reason]} · {snap.count} 条 ·{" "}
                    {snap.exp.toLocaleString("en-US")} EXP
                  </span>
                </div>
                {restoring === snap.id ? (
                  <div className="snapshots__confirm">
                    <button
                      type="button"
                      className="btn btn--small btn--primary"
                      onClick={() => {
                        const ok = onRestoreSnapshot(snap.id);
                        setRestoring(null);
                        setStatus({
                          kind: ok ? "ok" : "error",
                          message: ok
                            ? `已恢复到 ${readable(snap.at)} 的进度。`
                            : "恢复失败，快照可能已被清理。",
                          warnings: [],
                          errors: [],
                        } as Status);
                      }}
                    >
                      确认恢复
                    </button>
                    <button
                      type="button"
                      className="btn btn--small"
                      onClick={() => setRestoring(null)}
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn--small"
                    onClick={() => setRestoring(snap.id)}
                  >
                    恢复
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2 className="panel__title">导入存档</h2>
        <p className="panel__note">
          从 iCloud
          云盘恢复时用这里：选文件即可。导入会替换当前进度，校验不通过会整份拒绝，原有进度不受影响。
        </p>
        <div className="btn-row">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => fileRef.current?.click()}
          >
            从「文件」选择存档
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="visually-hidden"
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <details className="study-manage">
          <summary>高级：粘贴 JSON 恢复</summary>
          <label className="field">
            <span className="field__label">粘贴存档内容</span>
            <textarea
              className="save-textarea"
              rows={3}
              value={pastedText}
              placeholder='{"app":"realm-vocab-trainer","version":1,...}'
              onChange={(e) => setPastedText(e.target.value)}
            />
          </label>
          <div className="btn-row">
            <button
              type="button"
              className="btn"
              disabled={pastedText.trim().length === 0}
              onClick={() => applyText(pastedText)}
            >
              校验并导入
            </button>
          </div>
        </details>
      </section>

      <section className="panel">
        <h2 className="panel__title">当前存档</h2>
        <dl className="kv">
          <div className="kv__row">
            <dt>记录条数</dt>
            <dd>
              <b>{summary.count}</b> 条
            </dd>
          </div>
          <div className="kv__row">
            <dt>累计经验</dt>
            <dd>
              <b>{summary.exp.toLocaleString("en-US")}</b> EXP
            </dd>
          </div>
          <div className="kv__row kv__row--stack">
            <dt>推导境界</dt>
            <dd className="kv__realm">{summary.realm}</dd>
          </div>
        </dl>
        <p className="panel__note">
          备份包含修炼记录、学习分类、每日目标和修炼之约。旧版存档可继续导入。
        </p>
      </section>

      <details className="study-manage">
        <summary>高级：显示诊断与版本信息</summary>
        <ViewportDiag />
        <p className="diag">
          {currentOrigin()} · 构建 {buildLabel()}
        </p>
      </details>

      <section className="panel panel--danger">
        <h2 className="panel__title">危险操作</h2>
        <p className="panel__note">
          清空会删除本机全部学习与复习记录。执行前会自动存一份快照，但仍建议先备份到
          iCloud。
        </p>
        {!confirmReset ? (
          <div className="btn-row">
            <button
              type="button"
              className="btn btn--danger"
              onClick={() => setConfirmReset(true)}
            >
              清空全部进度
            </button>
          </div>
        ) : (
          <div className="btn-row">
            <button
              type="button"
              className="btn btn--danger"
              onClick={() => {
                onReset();
                setConfirmReset(false);
                setStatus({
                  kind: "ok",
                  message:
                    "已清空全部进度（清空前已自动存一份快照，可在上方恢复）。",
                  warnings: [],
                });
              }}
            >
              确认清空（不可撤销）
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setConfirmReset(false)}
            >
              取消
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
