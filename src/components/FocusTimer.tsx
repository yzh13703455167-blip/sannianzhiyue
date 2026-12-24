import { useEffect, useMemo, useRef, useState } from "react";
import { FOCUS_EXP_PER_MINUTE } from "../domain/records";
import { isDailyPlanId } from "../domain/studySettings";
import {
  elapsedMs,
  finishFocus,
  pauseFocus,
  remainingSeconds,
  restSeconds,
  resumeFocus,
  type FocusSession,
} from "../domain/focusSession";
export type { FocusSession } from "../domain/focusSession";
import { CultivatorAvatar } from "./CultivatorAvatar";
import { FocusAmbientEnergy } from "./FocusAmbientEnergy";
import type { AvatarVisual } from "../domain/avatar";
import type { RealmTheme } from "../domain/theme";

interface Props {
  session: FocusSession | null;
  onFinish: (session: FocusSession) => void;
  onChange: (session: FocusSession) => void;
  onClose: (session: FocusSession) => void;
  /** 中途收功：把已经修的时间按 6 秒 1 点结算掉 */
  onAbandon: (session: FocusSession) => void;
  /** 主界面同款人物 */
  visual: AvatarVisual;
  theme: RealmTheme;
  reduced: boolean;
}

function clock(totalSeconds: number, showHours = false): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const totalMinutes = Math.floor(s / 60);
  const mm = showHours ? totalMinutes % 60 : totalMinutes;
  const ss = s % 60;
  const minutesAndSeconds = `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
  return showHours ? `${Math.floor(s / 3600)}:${minutesAndSeconds}` : minutesAndSeconds;
}

/**
 * 倒计时结束后自动保存并休息。正计时在手动收功时保存。
 * 两种模式都以真实经过的时间计算，暂停时段不计入。
 */
export function FocusTimer({
  session,
  onFinish,
  onChange,
  onClose,
  onAbandon,
  visual,
  theme,
  reduced,
}: Props) {
  const [now, setNow] = useState(Date.now());
  const [confirming, setConfirming] = useState(false);
  const pausedBeforeRef = useRef(false);
  const finishedRef = useRef<string | null>(null);
  const closedRef = useRef<string | null>(null);
  const figureRef = useRef<HTMLDivElement>(null);
  const countUp = session?.minutes === null;
  const elapsed = session ? elapsedMs(session, now) : 0;
  const seconds = Math.floor(elapsed / 1000);
  const atLimit = countUp && elapsed >= session.durationMs;
  const paused = session?.runningSince === null || atLimit;
  const total = (session?.durationMs ?? 0) / 1000;
  const remaining = session ? remainingSeconds(session, now) : 0;
  const breakLeft = session ? restSeconds(session, now) : 0;
  useEffect(() => {
    if (!session) {
      finishedRef.current = null;
      closedRef.current = null;
      setConfirming(false);
      return;
    }
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 250);
    window.addEventListener("pageshow", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pageshow", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [session?.id]);
  useEffect(() => {
    if (!session) return;
    if (session.phase === "break") {
      if (finishedRef.current !== session.id) {
        finishedRef.current = session.id;
        onFinish(session);
      }
    } else if (session.minutes !== null && elapsed >= session.durationMs) {
      const complete = finishFocus(session, now);
      onChange(complete);
    }
  }, [session, elapsed, now, onFinish, onChange]);
  useEffect(() => {
    if (session?.phase === "break" && breakLeft <= 0 && document.visibilityState !== "hidden" && closedRef.current !== session.id) {
      closedRef.current = session.id;
      onClose(session);
    }
  },[session,breakLeft,now,onClose]);
  const togglePause = () => {
    if (!session) return;
    const at = Date.now();
    onChange(paused ? resumeFocus(session, at) : pauseFocus(session, at));
    setNow(at);
  };

  const ring = useMemo(() => {
    const ratio = countUp ? 1 : total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;
    const r = 96;
    const c = 2 * Math.PI * r;
    return { r, c, offset: c * (1 - ratio) };
  }, [countUp, remaining, total]);

  if (!session) return null;

  const done = session.phase === "break";
  const scheduled = isDailyPlanId(session.id);
  const earned = (session.minutes ?? 0) * FOCUS_EXP_PER_MINUTE;
  const showHours = countUp && seconds >= 3600;

  return (
    <div
      className="focus-run"
      role="dialog"
      aria-modal="true"
      aria-label="修炼中"
    >
      {!done && !reduced && <FocusAmbientEnergy active={!paused && !confirming} figure={figureRef} />}
      {!done && (
        <div className={`fr${paused ? " is-paused" : ""}`}>
          <div className="fr-top">
            <span className="fr-seal" aria-hidden="true">
              定
            </span>
            <span className="fr-top__text">
              入定中<small>{session.label}</small>
            </span>
          </div>

          <div className="fr-ring">
            <svg viewBox="0 0 240 240" aria-hidden="true">
              {/* 外圈刻度：六十刻 */}
              {Array.from({ length: 60 }, (_, i) => {
                const a = (Math.PI * 2 * i) / 60;
                const long = i % 5 === 0;
                const r1 = long ? 104 : 108;
                const r2 = 112;
                return (
                  <line
                    key={i}
                    x1={120 + Math.cos(a) * r1}
                    y1={120 + Math.sin(a) * r1}
                    x2={120 + Math.cos(a) * r2}
                    y2={120 + Math.sin(a) * r2}
                    stroke="rgba(232,196,106,0.35)"
                    strokeWidth={long ? 1.6 : 0.8}
                  />
                );
              })}
              <circle
                cx="120"
                cy="120"
                r="96"
                fill="none"
                stroke="rgba(255,255,255,0.07)"
                strokeWidth="7"
              />
              <circle
                className="fr-ring__progress"
                cx="120"
                cy="120"
                r="96"
                fill="none"
                stroke="var(--aura, #e8c46a)"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={ring.c}
                strokeDashoffset={ring.offset}
                transform="rotate(-90 120 120)"
              />
              <circle
                cx="120"
                cy="120"
                r="84"
                fill="none"
                stroke="rgba(232,196,106,0.16)"
                strokeWidth="1"
                strokeDasharray="2 8"
              />
            </svg>
            <div className={`fr-clock${showHours ? " fr-clock--long" : ""}`}>
              {paused && <span className="fr-clock__paused">已止息</span>}
              {countUp ? clock(seconds, showHours) : clock(remaining)}
            </div>
          </div>

          <div className="fr-figure" ref={figureRef}>
            <CultivatorAvatar
              visual={visual}
              theme={theme}
              pose="stand"
              absorbKey={0}
              absorbMs={1}
              breakKey={null}
              breakKind={null}
              breakMs={0}
              ascended={false}
              reduced={reduced}
            />
          </div>

          <p className="fr-meta">
            {countUp
              ? <>正计时 · 已累计 <b>{Math.floor(seconds / 6)}</b> EXP</>
              : <>{session.minutes} 分钟 · 完成可得 <b>{earned}</b> EXP</>}
          </p>

          <div className="fr-actions">
            <button type="button" className="fr-btn" onClick={togglePause} disabled={atLimit}>
              {paused ? "继续入定" : "止息"}
            </button>
            <button
              type="button"
              className="fr-btn fr-btn--ghost"
              onClick={() => {
                pausedBeforeRef.current = paused;
                onChange(pauseFocus(session));
                setConfirming(true);
              }}
            >
              收功
            </button>
          </div>
          <p className="fr-hint">
            {atLimit ? "已达单次记录上限，请收功保存。" : "可锁屏、可切后台，计时按真实时间走"}
          </p>
        </div>
      )}

      {confirming && (
        <div
          className="fr-confirm"
          role="dialog"
          aria-modal="true"
          aria-label="结束本次修炼"
        >
          <div className="fr-confirm__panel">
            <span className="fr-confirm__seal" aria-hidden="true">
              定
            </span>
            <p className="fr-confirm__text">结束本次修炼？</p>
            <p className="study-help">{scheduled
              ? "提前结束后计划仍待完成。完整倒计时结束才结算经验。"
              : <>保留已专注的 {Math.floor(elapsedMs(session) / 1000)} 秒，结算{" "}
                  {Math.floor(elapsedMs(session) / 6000)} EXP。
                  {countUp ? "时长计入修行录。" : "本次不计完整一轮。"}</>}
            </p>
            <div className="fr-confirm__actions">
              <button
                type="button"
                className="fr-btn fr-btn--ghost"
                onClick={() => {
                  setConfirming(false);
                  if (!pausedBeforeRef.current) onChange(resumeFocus(session));
                  setNow(Date.now());
                }}
              >
                继续修炼
              </button>
              <button
                type="button"
                className="fr-btn fr-btn--primary"
                onClick={() => {
                  setConfirming(false);
                  onAbandon(session);
                }}
              >
                结束
              </button>
            </div>
          </div>
        </div>
      )}

      {done && (
        <div className="fr fr--done">
          <div className="fr-top">
            <span className="fr-seal fr-seal--break" aria-hidden="true">
              歇
            </span>
            <span className="fr-top__text">
              休整中<small>刚完成「{session.label}」</small>
            </span>
          </div>

          <div className="fr-break-clock">{clock(breakLeft)}</div>
          <p className="fr-break-text">
            本轮修得 <b>{earned} EXP</b>，
            {breakLeft > 0 ? "让气机缓一缓。" : "休整结束，随时可以再来一轮。"}
          </p>

          <div className="fr-actions">
            <button
              type="button"
              className="focus-btn focus-btn--primary fr-close"
              onClick={()=>{
                if (closedRef.current === session.id) return;
                closedRef.current = session.id;
                onClose(session);
              }}
              aria-label="结束休息并查看修炼成果"
            >
              收功
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
