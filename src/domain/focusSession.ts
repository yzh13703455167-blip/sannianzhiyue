import { IS_TEST, STORAGE_KEY } from "../config/variant";
import {
  BREAK_SECONDS,
  FOCUS_MAX_MINUTES,
  MAX_RECORD_WORDS,
  focusFields,
  localDateKey,
  type TrainRecord,
} from "./records";
import { isDailyPlanId, type DailyStudyPlan } from "./studySettings";

export const FOCUS_SESSION_KEY = `${STORAGE_KEY}/focus-session`;
const FOCUS_PRESET_KEY = `${STORAGE_KEY}/focus-preset`;
// Legacy count-up sessions can still be restored and settled without losing progress.
const COUNT_UP_LIMIT_MS = MAX_RECORD_WORDS * 6000;

export interface FocusSession {
  id: string;
  label: string;
  categoryId?: string;
  /** null is accepted only for restoring a legacy count-up session. */
  minutes: number | null;
  startedAt: number;
  durationMs: number;
  segments: Array<{ start: number; end: number }>;
  runningSince: number | null;
  phase: "focus" | "break";
  completedAt?: number;
}

export interface FocusPreset {
  categoryId: string;
  minutes: number;
}

export function loadFocusPreset(): FocusPreset | null {
  try {
    const preset = JSON.parse(localStorage.getItem(FOCUS_PRESET_KEY) ?? "null");
    if (typeof preset?.categoryId !== "string" || !preset.categoryId || preset.categoryId.length > 128) return null;
    const minutes = preset.minutes;
    // Old count-up shortcuts must never start a new unbounded session.
    if (!Number.isInteger(minutes) || minutes < 25 || minutes > FOCUS_MAX_MINUTES || minutes % 5 !== 0) return null;
    return { categoryId: preset.categoryId, minutes };
  } catch {
    return null;
  }
}

export function saveFocusPreset(preset: FocusPreset): void {
  try {
    localStorage.setItem(FOCUS_PRESET_KEY, JSON.stringify(preset));
  } catch {
    // The current tab can still use the most recent selection.
  }
}
export function createFocusSession(
  label: string,
  minutes: number,
  categoryId?: string,
  now = Date.now(),
  fast = false,
): FocusSession {
  if (!Number.isFinite(minutes)) throw new Error("请选择有效的倒计时时长");
  const target = Math.max(5, Math.min(180, Math.round(minutes)));
  return {
    id: `session_${now.toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
    label: label.trim().slice(0, 24) || "修炼",
    categoryId,
    minutes: target,
    startedAt: now,
    durationMs: IS_TEST && fast ? 1000 : target * 60000,
    segments: [],
    runningSince: now,
    phase: "focus",
  };
}

export function createPlannedFocusSession(plan: DailyStudyPlan, now = Date.now(), fast = false): FocusSession {
  return {
    ...createFocusSession(plan.title, plan.minutes, plan.categoryId, now, fast),
    id: plan.id,
  };
}

export function completedDailyPlanIds(records: readonly TrainRecord[]): Set<string> {
  return new Set(records.flatMap((record) =>
    record.focusCompleted && record.sessionId && isDailyPlanId(record.sessionId)
      ? [record.sessionId]
      : [],
  ));
}
export function elapsedMs(session: FocusSession, now = Date.now()): number {
  const stored = session.segments.reduce((n, s) => n + s.end - s.start, 0);
  return Math.max(
    0,
    Math.min(
      session.durationMs,
      stored +
        (session.runningSince === null
          ? 0
          : Math.max(0, now - session.runningSince)),
    ),
  );
}
export function remainingSeconds(
  session: FocusSession,
  now = Date.now(),
): number {
  return Math.max(0, (session.durationMs - elapsedMs(session, now)) / 1000);
}
export function pauseFocus(
  session: FocusSession,
  now = Date.now(),
): FocusSession {
  if (session.runningSince === null || session.phase !== "focus")
    return session;
  const stored = session.segments.reduce((n, s) => n + s.end - s.start, 0);
  const end = Math.min(
    now,
    session.runningSince + Math.max(0, session.durationMs - stored),
  );
  return {
    ...session,
    runningSince: null,
    segments:
      end > session.runningSince
        ? [...session.segments, { start: session.runningSince, end }]
        : session.segments,
  };
}
export function resumeFocus(
  session: FocusSession,
  now = Date.now(),
): FocusSession {
  return session.phase === "focus" && session.runningSince === null
    ? { ...session, runningSince: now }
    : session;
}
export function finishFocus(
  session: FocusSession,
  now = Date.now(),
): FocusSession {
  if (session.phase === "break" || session.minutes === null) return session;
  const paused = pauseFocus(session, now);
  const completedAt = paused.segments[paused.segments.length - 1]?.end ?? now;
  return { ...paused, phase: "break", completedAt };
}
export function restSeconds(session: FocusSession, now = Date.now()): number {
  return Math.max(
    0,
    Math.ceil(
      ((session.completedAt ?? now) + BREAK_SECONDS * 1000 - now) / 1000,
    ),
  );
}
export function focusRecord(
  session: FocusSession,
  completed: boolean,
  now = Date.now(),
): TrainRecord | null {
  const stopped = pauseFocus(session, now);
  const elapsed = elapsedMs(stopped, now);
  if (isDailyPlanId(stopped.id) &&
      (!completed || stopped.phase !== "break" || elapsed < stopped.durationMs)) return null;
  const target = stopped.minutes;
  const fast = target !== null && stopped.durationMs !== target * 60000;
  const fullRound = completed && target !== null;
  const seconds = fullRound
    ? target * 60
    : Math.floor(fast ? (elapsed / stopped.durationMs) * target * 60 : elapsed / 1000);
  if (seconds < 1) return null;
  const exp = Math.floor(seconds / 6);
  const lastSegment = stopped.segments[stopped.segments.length - 1];
  return {
    id: `focus_${stopped.id}`,
    sessionId: stopped.id,
    date: localDateKey(stopped.startedAt),
    timestamp: stopped.startedAt,
    endedAt: stopped.completedAt ?? (target === null ? lastSegment?.end ?? now : now),
    type: "custom",
    label: stopped.label,
    categoryId: stopped.categoryId,
    words: fullRound ? target : exp,
    exp,
    expPerWord: fullRound ? 10 : 1,
    unit: fullRound ? "分钟" : "点",
    focusSeconds: seconds,
    focusCompleted: fullRound,
    ...(fast ? { testOnly: true } : { focusSegments: stopped.segments }),
  };
}

function validTiming(session: FocusSession): boolean {
  if (session.minutes === null)
    return !isDailyPlanId(session.id) && session.durationMs === COUNT_UP_LIMIT_MS && session.phase === "focus";
  return (
    Number.isInteger(session.minutes) &&
    session.minutes >= 5 &&
    session.minutes <= 180 &&
    (session.durationMs === session.minutes * 60000 ||
      (IS_TEST && session.durationMs === 1000))
  );
}

export function saveFocusSession(
  session: FocusSession | null,
  storage?: Storage,
): boolean {
  try {
    const s = storage ?? window.localStorage;
    if (session) s.setItem(FOCUS_SESSION_KEY, JSON.stringify(session));
    else s.removeItem(FOCUS_SESSION_KEY);
    return true;
  } catch {
    return false;
  }
}
export function loadFocusSession(storage?: Storage): FocusSession | null {
  try {
    const raw = (storage ?? window.localStorage).getItem(FOCUS_SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as FocusSession;
    if (
      !s ||
      typeof s.id !== "string" ||
      s.id.length > 100 ||
      typeof s.label !== "string" ||
      !s.label.trim() ||
      s.label.length > 24 ||
      !validTiming(s) ||
      !Number.isFinite(s.startedAt) ||
      s.startedAt <= 0 ||
      !Array.isArray(s.segments) ||
      !["focus", "break"].includes(s.phase) ||
      (s.runningSince !== null &&
        (!Number.isFinite(s.runningSince) || s.runningSince < s.startedAt))
    )
      return null;
    const seconds = Math.max(
      1,
      Math.round(s.segments.reduce((n, x) => n + x.end - x.start, 0) / 1000),
    );
    if (
      !focusFields({
        timestamp: s.startedAt,
        focusSeconds: seconds,
        focusSegments: s.segments,
      }).ok
    )
      return null;
    if (
      s.phase === "break" &&
      (!Number.isFinite(s.completedAt) || s.completedAt! < s.startedAt)
    )
      return null;
    return s;
  } catch {
    return null;
  }
}
