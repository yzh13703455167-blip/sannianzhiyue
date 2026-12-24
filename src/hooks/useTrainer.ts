import {
  saveStudySettings,
  STUDY_SETTINGS_EVENT,
} from "../domain/studySettings";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BATCH_STORAGE_KEY, DEFAULT_BATCH, IS_TEST } from "../config/variant";
import { detectPromotion, levelForExp, progressForExp } from "../domain/realm";
import {
  debugRecordsForExp,
  debugExperience,
  withdrawDebugExperience,
} from "../domain/debugMode";
import {
  FOCUS_EXP_PER_MINUTE,
  createRecord,
  expForRecord,
  localDateKey,
  MAX_RECORD_WORDS,
  type ActionButtonSpec,
  type ActivitySpec,
  type TrainRecord,
} from "../domain/records";
import { focusRecord, type FocusSession } from "../domain/focusSession";
import type { TrainEvent } from "../domain/events";
import {
  computeStreak,
  computeTotals,
  dailyHistory,
  sumExp,
} from "../domain/stats";
import { planJump } from "../domain/testTools";
import { animDurationForAction } from "../domain/avatar";
import { loadFromStorage, saveToStorage } from "../domain/storage";
import { useDayKey } from "./useDayKey";
import {
  createSnapshot,
  getSnapshot,
  listSnapshots,
  maybeAutoSnapshot,
  type Snapshot,
} from "../domain/backup";

/** 同一按钮的冷却时间，用于拦掉误触的双击（不影响「学习完立刻复习」） */
export const CLICK_COOLDOWN_MS = 220;

function loadBatches(): number {
  if (!IS_TEST) return 1;
  try {
    const raw = window.localStorage.getItem(BATCH_STORAGE_KEY);
    const value = raw ? Number(raw) : DEFAULT_BATCH;
    return Number.isInteger(value) && value > 0 ? value : DEFAULT_BATCH;
  } catch {
    return DEFAULT_BATCH;
  }
}

export interface Trainer {
  records: TrainRecord[];
  totals: ReturnType<typeof computeTotals>;
  level: ReturnType<typeof levelForExp>;
  progress: ReturnType<typeof progressForExp>;
  streak: number;
  history: ReturnType<typeof dailyHistory>;
  lastEvent: TrainEvent | null;
  /** 正在冷却中的按钮 id */
  cooling: string | null;
  /** 载入本地存档时的提示信息 */
  notice: string | null;
  dismissNotice: () => void;
  /** 弹一条提示（云端同步等场景用） */
  notify: (message: string) => void;
  /** 记录一次按钮点击，返回本次事件（冷却中被拦下则返回 null） */
  commit: (spec: ActionButtonSpec) => TrainEvent | null;
  /** 从「选择修炼内容」里添加一项（一份 / 一组 / 一次） */
  addEntry: (activity: ActivitySpec) => TrainEvent | null;
  /** 添加一条自定义项目（名称 + 每次经验） */
  addCustom: (custom: { name: string; exp: number }) => TrainEvent | null;
  /** 番茄钟结算：按分钟记经验（1 分钟 = 10 EXP） */
  settleFocus: (session: FocusSession, completed: boolean) => TrainEvent | null;
  /** 只重放已结算的完整轮反馈，不写记录或再次发放经验。 */
  replayFocusFeedback: (session: FocusSession) => TrainEvent | null;
  addFocus: (input: {
    label: string;
    minutes: number;
    /** 开始时刻（默认现在）；晨暮丹按开始时间判断是否在 08:00 前 */
    startedAt?: number;
  }) => TrainEvent | null;
  /** 调试用：直接加一段经验（会拆成合法的自定义记录） */
  addDebugExp: (exp: number) => TrainEvent | null;
  withdrawDebugExp: (exp: number) => number;
  debugExp: number;
  /** 中途收功：按已修炼的秒数折算经验（每 6 秒 1 点） */
  addPartialExp: (exp: number, seconds: number) => TrainEvent | null;
  /** 改一条记录的组数；words = 组数 × 每组单位 */
  updateEntry: (id: string, words: number) => void;
  /** 删掉一条记录 */
  removeEntry: (id: string) => void;
  /** 导入存档（已通过校验） */
  replaceRecords: (records: TrainRecord[], message?: string) => void;
  /** 用云端合并后的记录替换本机（不改变 mutation 计数，不会反过来触发上传） */
  applyRemote: (records: TrainRecord[]) => void;
  /** 用云端覆盖本机（破坏性操作：会先自动存一份快照） */
  replaceWithRemote: (records: TrainRecord[]) => void;
  /** 清空全部进度 */
  resetAll: () => void;
  /** 本机此前是否存过存档（用于判断要不要从本地镜像恢复） */
  hadLocalSave: boolean;
  /** 最近一次本地变更：append = 新增记录；replace = 整份替换；reset = 清空 */
  mutation: { seq: number; kind: MutationKind };
  /** 测试版：一次点击合并记账的次数（正式版恒为 1） */
  batches: number;
  setBatches: (value: number) => void;
  /** 测试版：直接把进度推进到指定累计经验，返回落点经验或 null */
  jumpTo: (targetExp: number) => number | null;
  /** 自动快照列表（最新的在前） */
  snapshots: Snapshot[];
  /** 恢复到某份快照，恢复前会先给当前进度存一份 */
  restoreSnapshot: (id: string) => boolean;
}

export type MutationKind = "append" | "replace" | "reset";

export interface Mutation {
  seq: number;
  kind: MutationKind;
}

export function useTrainer(): Trainer {
  const day = useDayKey();
  const [initial] = useState(() => loadFromStorage());
  const [records, setRecords] = useState<TrainRecord[]>(initial.records);
  const [notice, setNotice] = useState<string | null>(initial.error ?? null);
  const [lastEvent, setLastEvent] = useState<TrainEvent | null>(null);
  const [cooling, setCooling] = useState<string | null>(null);
  const [batches, setBatchesState] = useState<number>(() => loadBatches());
  const [snapshots, setSnapshots] = useState<Snapshot[]>(() => listSnapshots());
  const [mutation, setMutation] = useState<Mutation>({
    seq: 0,
    kind: "append",
  });

  const recordsRef = useRef(records);
  /** 每个按钮各自记录上一次触发时间：拦住同一个按钮的重复触发，
   *  但「学习一词」和「学习十词」互不干扰，可以连续交替点 */
  const lastFiredAt = useRef<Record<string, number>>({});
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshSnapshots = useCallback(() => setSnapshots(listSnapshots()), []);
  const bumpMutation = useCallback((kind: MutationKind) => {
    setMutation((prev) => ({ seq: prev.seq + 1, kind }));
  }, []);

  /**
   * 载入失败时（本地存档损坏），挂载瞬间 records 是空的。
   * 如果这时照常写回，就会用一份空存档覆盖掉那份可能还能抢救的原始数据。
   * 所以第一次持久化要跳过 —— 原始内容已经由 loadFromStorage 另存了副本。
   */
  const skipFirstPersist = useRef(initial.error !== undefined);

  // 唯一的持久化出口：任何记录变化都写回 localStorage，并按需补一份自动快照
  useEffect(() => {
    if (skipFirstPersist.current) {
      skipFirstPersist.current = false;
      return;
    }
    saveToStorage(records);
    if (maybeAutoSnapshot(records)) refreshSnapshots();
  }, [records, refreshSnapshots]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  useEffect(() => {
    const saveSettings = () => saveToStorage(recordsRef.current);
    window.addEventListener(STUDY_SETTINGS_EVENT, saveSettings);
    return () => window.removeEventListener(STUDY_SETTINGS_EVENT, saveSettings);
  }, []);

  const setBatches = useCallback((value: number) => {
    if (!IS_TEST) return;
    const safe = Number.isInteger(value) && value > 0 ? value : 1;
    setBatchesState(safe);
    try {
      window.localStorage.setItem(BATCH_STORAGE_KEY, String(safe));
    } catch {
      /* 忽略配额问题 */
    }
  }, []);

  const commit = useCallback(
    (spec: ActionButtonSpec): TrainEvent | null => {
      const now = Date.now();
      if (now - (lastFiredAt.current[spec.id] ?? 0) < CLICK_COOLDOWN_MS)
        return null;
      lastFiredAt.current[spec.id] = now;

      setCooling(spec.id);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCooling(null), CLICK_COOLDOWN_MS);

      const prev = recordsRef.current;
      const record = createRecord(spec.type, spec.words, now, batches);
      const next = [...prev, record];
      recordsRef.current = next;
      setRecords(next);
      bumpMutation("append");

      const beforeExp = sumExp(prev);
      const afterExp = beforeExp + record.exp;
      const event: TrainEvent = {
        id: record.id,
        buttonId: spec.id,
        type: spec.type,
        words: record.words,
        expGain: record.exp,
        beforeExp,
        afterExp,
        promotion: detectPromotion(sumExp(prev), sumExp(next)),
        animMs: animDurationForAction(record.type, record.words),
        at: record.timestamp,
      };
      setLastEvent(event);
      return event;
    },
    [batches, bumpMutation],
  );

  const addEntry = useCallback(
    (activity: ActivitySpec): TrainEvent | null =>
      commit({
        id: activity.id,
        type: activity.type,
        words: activity.unitSize,
        label: activity.label,
        caption: activity.caption,
        size: "primary",
      }),
    [commit],
  );

  const settleFocus = useCallback(
    (session: FocusSession, completed: boolean): TrainEvent | null => {
      const record = focusRecord(session, completed);
      if (
        !record ||
        recordsRef.current.some(
          (r) => r.id === record.id || r.sessionId === session.id,
        )
      )
        return null;
      const prev = recordsRef.current,
        next = [...prev, record];
      recordsRef.current = next;
      saveToStorage(next);
      setRecords(next);
      bumpMutation("append");
      const beforeExp = sumExp(prev),
        afterExp = sumExp(next);
      const event: TrainEvent = {
        id: record.id,
        buttonId: record.id,
        type: "custom",
        words: Math.max(1, Math.floor((record.focusSeconds ?? 0) / 60)),
        expGain: record.exp,
        beforeExp,
        afterExp,
        promotion: detectPromotion(beforeExp, afterExp),
        animMs: 1200,
        at: record.timestamp,
      };
      setLastEvent(record.exp > 0 ? event : null);
      if (record.exp === 0)
        setNotice(`已记录${record.focusSeconds}秒专注，不足6秒不计经验。`);
      return event;
    },
    [bumpMutation],
  );

  const replayFocusFeedback = useCallback((session: FocusSession): TrainEvent | null => {
    const record = recordsRef.current.find(r => r.sessionId === session.id && r.focusCompleted === true);
    if (!record || record.exp <= 0) return null;
    const afterExp = sumExp(recordsRef.current), beforeExp = Math.max(0,afterExp-record.exp);
    const event: TrainEvent = {
      id: record.id, buttonId: record.id, type: "custom",
      words: Math.max(1,Math.floor((record.focusSeconds??0)/60)),
      expGain: record.exp, beforeExp, afterExp,
      promotion: detectPromotion(beforeExp,afterExp), animMs:1200, at:Date.now(),
    };
    setLastEvent(event);
    return event;
  }, []);

  const addFocus = useCallback(
    (input: {
      label: string;
      minutes: number;
      startedAt?: number;
    }): TrainEvent => {
      const now = Date.now();
      const startAt = input.startedAt ?? now;
      const minutes = Math.max(1, Math.round(input.minutes));
      const rate = FOCUS_EXP_PER_MINUTE;
      const record: TrainRecord = {
        id: `f_${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        date: localDateKey(startAt),
        timestamp: startAt,
        type: "custom",
        words: minutes,
        exp: minutes * rate,
        label: input.label.trim().slice(0, 24) || "修炼",
        expPerWord: rate,
        unit: "分钟",
      };
      const prev = recordsRef.current;
      const next = [...prev, record];
      recordsRef.current = next;
      setRecords(next);
      bumpMutation("append");

      const beforeExp = sumExp(prev);
      const afterExp = beforeExp + record.exp;
      const event: TrainEvent = {
        id: record.id,
        buttonId: record.id,
        type: record.type,
        words: record.words,
        expGain: record.exp,
        beforeExp,
        afterExp,
        promotion: detectPromotion(sumExp(prev), sumExp(next)),
        animMs: 1200,
        at: record.timestamp,
      };
      setLastEvent(event);
      return event;
    },
    [bumpMutation],
  );

  const addPartialExp = useCallback(
    (exp: number, seconds: number): TrainEvent | null => {
      if (exp <= 0) return null;
      const now = Date.now();
      // 单条记录上限 10000 点：超长局拆成几条，避免存档校验拒绝
      const chunks: number[] = [];
      let left = exp;
      while (left > 0) {
        const chunk = Math.min(left, 10_000);
        chunks.push(chunk);
        left -= chunk;
      }
      const records: TrainRecord[] = chunks.map((chunk, index) => ({
        id: `p_${now.toString(36)}_${index}${Math.random().toString(36).slice(2, 5)}`,
        date: localDateKey(now),
        timestamp: now + index,
        type: "custom",
        words: chunk,
        exp: chunk,
        label: "中途收功",
        expPerWord: 1,
        unit: "点",
      }));
      const record = records[records.length - 1]!;
      const prev = recordsRef.current;
      const next = [...prev, ...records];
      recordsRef.current = next;
      setRecords(next);
      bumpMutation("append");
      const beforeExp = sumExp(prev);
      const afterExp = beforeExp + exp;
      const event: TrainEvent = {
        id: record.id,
        buttonId: record.id,
        type: record.type,
        words: Math.max(1, Math.round(seconds / 60)),
        expGain: exp,
        beforeExp,
        afterExp,
        promotion: detectPromotion(sumExp(prev), sumExp(next)),
        animMs: 900,
        at: now,
      };
      setLastEvent(event);
      return event;
    },
    [bumpMutation],
  );

  const addDebugExp = useCallback(
    (exp: number): TrainEvent | null => {
      if (!IS_TEST) return null;
      const now = Date.now();
      const extra = debugRecordsForExp(exp, now);
      if (!extra.length) return null;
      const prev = recordsRef.current;
      const next = [...prev, ...(extra as unknown as TrainRecord[])];
      recordsRef.current = next;
      setRecords(next);
      bumpMutation("append");
      const beforeExp = sumExp(prev);
      const afterExp = beforeExp + exp;
      const last = next[next.length - 1]!;
      const event: TrainEvent = {
        id: last.id,
        buttonId: last.id,
        type: last.type,
        words: last.words,
        expGain: exp,
        beforeExp,
        afterExp,
        promotion: detectPromotion(sumExp(prev), sumExp(next)),
        animMs: 900,
        at: now,
      };
      setLastEvent(event);
      return event;
    },
    [bumpMutation],
  );

  const withdrawDebugExp = useCallback(
    (amount: number): number => {
      if (!IS_TEST) return 0;
      const result = withdrawDebugExperience(recordsRef.current, amount);
      if (!result.removed) return 0;
      createSnapshot(recordsRef.current, "manual");
      recordsRef.current = result.records;
      setRecords(result.records);
      setLastEvent(null);
      bumpMutation("replace");
      refreshSnapshots();
      setNotice(
        `已撤回 ${result.removed.toLocaleString("zh-CN")} 调试经验，境界已重新核算。`,
      );
      return result.removed;
    },
    [bumpMutation, refreshSnapshots],
  );

  const addCustom = useCallback(
    (custom: { name: string; exp: number }): TrainEvent => {
      const now = Date.now();
      const record: TrainRecord = {
        id: `c_${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        date: localDateKey(now),
        timestamp: now,
        type: "custom",
        words: 1,
        exp: custom.exp,
        label: custom.name.trim().slice(0, 24) || "自定义",
        expPerWord: custom.exp,
        unit: "次",
      };
      const prev = recordsRef.current;
      const next = [...prev, record];
      recordsRef.current = next;
      setRecords(next);
      bumpMutation("append");

      const beforeExp = sumExp(prev);
      const afterExp = beforeExp + record.exp;
      const event: TrainEvent = {
        id: record.id,
        buttonId: record.id,
        type: record.type,
        words: record.words,
        expGain: record.exp,
        beforeExp,
        afterExp,
        promotion: detectPromotion(sumExp(prev), sumExp(next)),
        animMs: animDurationForAction(record.type, record.words),
        at: record.timestamp,
      };
      setLastEvent(event);
      return event;
    },
    [bumpMutation],
  );

  const updateEntry = useCallback(
    (id: string, words: number) => {
      const safe = Math.max(1, Math.min(MAX_RECORD_WORDS, Math.round(words)));
      const next = recordsRef.current.map((record) =>
        record.id === id
          ? { ...record, words: safe, exp: expForRecord(record, safe) }
          : record,
      );
      recordsRef.current = next;
      setRecords(next);
      bumpMutation("replace");
    },
    [bumpMutation],
  );

  const removeEntry = useCallback(
    (id: string) => {
      const next = recordsRef.current.filter((record) => record.id !== id);
      recordsRef.current = next;
      setRecords(next);
      setLastEvent(null);
      bumpMutation("replace");
    },
    [bumpMutation],
  );

  const replaceRecords = useCallback(
    (next: TrainRecord[], message?: string) => {
      // 导入会整份替换进度，先把当前状态留一份，导错了还能退回来
      if (recordsRef.current.length > 0)
        createSnapshot(recordsRef.current, "before-import");
      recordsRef.current = next;
      setRecords(next);
      setNotice(message ?? null);
      bumpMutation("replace");
      refreshSnapshots();
    },
    [refreshSnapshots, bumpMutation],
  );

  const resetAll = useCallback(() => {
    if (recordsRef.current.length > 0)
      createSnapshot(recordsRef.current, "before-reset");
    recordsRef.current = [];
    setRecords([]);
    setLastEvent(null);
    setNotice("已清空全部进度。");
    bumpMutation("reset");
    refreshSnapshots();
  }, [refreshSnapshots, bumpMutation]);

  /** 云端合并结果写回本机：只更新记录，不算一次本地变更（否则会立刻反向上传） */
  const applyRemote = useCallback(
    (next: TrainRecord[]) => {
      recordsRef.current = next;
      setRecords(next);
      refreshSnapshots();
    },
    [refreshSnapshots],
  );

  /** 「用云端覆盖本机」是破坏性的，先留一份快照再替换 */
  const replaceWithRemote = useCallback(
    (next: TrainRecord[]) => {
      if (recordsRef.current.length > 0)
        createSnapshot(recordsRef.current, "before-import");
      recordsRef.current = next;
      setRecords(next);
      refreshSnapshots();
    },
    [refreshSnapshots],
  );

  const restoreSnapshot = useCallback(
    (id: string): boolean => {
      const snap = getSnapshot(id);
      if (!snap) return false;
      if (recordsRef.current.length > 0)
        createSnapshot(recordsRef.current, "before-restore");
      if (snap.settings) saveStudySettings(snap.settings);
      recordsRef.current = snap.records;
      setRecords(snap.records);
      setLastEvent(null);
      setNotice(
        `已恢复到 ${new Date(snap.at).toLocaleString("zh-CN")} 的快照。`,
      );
      bumpMutation("replace");
      refreshSnapshots();
      return true;
    },
    [refreshSnapshots, bumpMutation],
  );

  /** 测试版快进：按标准记录补足经验缺口，不发明任何新记录类型 */
  const jumpTo = useCallback(
    (targetExp: number): number | null => {
      if (!IS_TEST) return null;
      const prev = recordsRef.current;
      const plan = planJump(sumExp(prev), targetExp);
      if (!plan) return null;

      const next = [...prev, ...plan.records];
      recordsRef.current = next;
      setRecords(next);
      bumpMutation("append");

      const beforeExp = sumExp(prev);
      setLastEvent({
        id: `jump-${plan.landedExp}-${prev.length}`,
        buttonId: "test-jump",
        type: "learn",
        words: plan.records.reduce((sum, r) => sum + r.words, 0),
        expGain: plan.gain,
        beforeExp,
        afterExp: plan.landedExp,
        promotion: detectPromotion(beforeExp, plan.landedExp),
        animMs: animDurationForAction("learn", 10),
        at: Date.now(),
      });
      return plan.landedExp;
    },
    [bumpMutation],
  );

  const totals = useMemo(() => computeTotals(records, day), [records, day]);
  const progress = useMemo(() => progressForExp(totals.exp), [totals.exp]);
  const streak = useMemo(() => computeStreak(records, day), [records, day]);
  const history = useMemo(() => dailyHistory(records), [records]);
  const level = progress.level;

  return {
    records,
    totals,
    level,
    progress,
    streak,
    history,
    lastEvent,
    cooling,
    notice,
    dismissNotice: () => setNotice(null),
    notify: (message: string) => setNotice(message),
    commit,
    addEntry,
    addCustom,
    addDebugExp,
    withdrawDebugExp,
    debugExp: debugExperience(records),
    addPartialExp,
    addFocus,
    settleFocus,
    replayFocusFeedback,
    updateEntry,
    removeEntry,
    replaceRecords,
    applyRemote,
    replaceWithRemote,
    resetAll,
    hadLocalSave: initial.hadSave === true,
    mutation,
    batches,
    setBatches,
    jumpTo,
    snapshots,
    restoreSnapshot,
  };
}
