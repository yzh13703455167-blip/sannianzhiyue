import {
  DAILY_LEARN_GOAL,
  isBodyActionType,
  localDateKey,
  setsForRecord,
  type BodyActionType,
  type TrainRecord,
  isTestRecord,
  isCompletedFocus,
} from "./records";
import { IS_TEST } from "../config/variant";
import { completedOnDate, focusSecondsByDate } from "./focusTime";

/** 各体修动作的累计次数 */
export type BodyByType = Record<BodyActionType, number>;

function emptyBodyByType(): BodyByType {
  return {
    pullup: 0,
    pushup: 0,
    pushup2: 0,
    crunch: 0,
    crunch2: 0,
    curl: 0,
    clap: 0,
    twist: 0,
    grip: 0,
    armbar: 0,
  };
}

/** 记录集合的汇总结果 */
export interface Totals {
  /** 累计获得经验（英语 + 体修） */
  exp: number;
  /** 累计学习新词数 */
  learnWords: number;
  /** 累计复习词数 */
  reviewWords: number;
  /** 累计学习操作次数 */
  learnCount: number;
  /** 累计复习操作次数 */
  reviewCount: number;
  /** 今日学习新词数 */
  todayLearnWords: number;
  /** 今日复习词数 */
  todayReviewWords: number;
  /** 今日获得经验（含体修） */
  todayExp: number;
  /** 今日是否达成 50 词新词目标 */
  dailyGoalReached: boolean;
  /** 今日目标完成度 0..1 */
  dailyGoalRatio: number;
  /** 今日新词目标还差多少个 */
  dailyGoalRemaining: number;
  /** 累计修炼时长（分钟，番茄钟记录） */
  focusMinutes: number;
  /** 今日修炼时长（分钟） */
  todayFocusMinutes: number;
  /** 今日完成了几轮番茄钟 */
  todaySessions: number;
  /** 累计番茄钟轮数 */
  focusSessions: number;
  /** 首次记录时间戳 */
  firstTimestamp: number | null;
  /** 最近一次记录时间戳 */
  lastTimestamp: number | null;

  // ── 体修 ──────────────────────────────────────────────
  /** 累计体修次数 */
  bodyReps: number;
  /** 累计体修组数 */
  bodySets: number;
  /** 累计体修经验 */
  bodyExp: number;
  /** 体修操作次数 */
  bodyCount: number;
  /** 今日体修次数 */
  todayBodyReps: number;
  /** 今日体修组数 */
  todayBodySets: number;
  /** 今日体修经验 */
  todayBodyExp: number;
  /** 各动作累计次数 */
  bodyByType: BodyByType;
  /** 各动作今日次数 */
  todayBodyByType: BodyByType;
}

export function sumExp(records: readonly TrainRecord[]): number {
  let total = 0;
  for (const r of records) if (IS_TEST || !isTestRecord(r)) total += r.exp;
  return total;
}

export function computeTotals(
  records: readonly TrainRecord[],
  today = localDateKey(),
): Totals {
  let exp = 0;
  let learnWords = 0;
  let reviewWords = 0;
  let learnCount = 0;
  let reviewCount = 0;
  let todayLearnWords = 0;
  let todayReviewWords = 0;
  let todayExp = 0;
  let focusMinutes = 0;
  let todayFocusMinutes = 0;
  let todaySessions = 0;
  let focusSessions = 0;
  let firstTimestamp: number | null = null;
  let lastTimestamp: number | null = null;

  let bodyReps = 0;
  let bodySets = 0;
  let bodyExp = 0;
  let bodyCount = 0;
  let todayBodyReps = 0;
  let todayBodySets = 0;
  let todayBodyExp = 0;
  const bodyByType = emptyBodyByType();
  const todayBodyByType = emptyBodyByType();

  for (const r of records) {
    if (!IS_TEST && isTestRecord(r)) continue;
    exp += r.exp;
    if (r.type === "learn") {
      learnWords += r.words;
      learnCount += 1;
    } else if (r.type === "review") {
      reviewWords += r.words;
      reviewCount += 1;
    } else if (isCompletedFocus(r)) {
      focusSessions += 1;
    } else if (isBodyActionType(r.type)) {
      const sets = setsForRecord(r);
      bodyReps += r.words;
      bodySets += sets;
      bodyExp += r.exp;
      bodyCount += 1;
      bodyByType[r.type] += r.words;
      if (r.date === today) {
        todayBodyReps += r.words;
        todayBodySets += sets;
        todayBodyExp += r.exp;
        todayBodyByType[r.type] += r.words;
      }
    }
    if (r.date === today) {
      if (r.type === "learn") todayLearnWords += r.words;
      else if (r.type === "review") todayReviewWords += r.words;
      todayExp += r.exp;
    }
    if (firstTimestamp === null || r.timestamp < firstTimestamp)
      firstTimestamp = r.timestamp;
    if (lastTimestamp === null || r.timestamp > lastTimestamp)
      lastTimestamp = r.timestamp;
  }

  const dailyGoalRatio = Math.min(1, todayLearnWords / DAILY_LEARN_GOAL);
  const byDate = focusSecondsByDate(records);
  focusMinutes = [...byDate.values()].reduce((n, s) => n + s, 0) / 60;
  todayFocusMinutes = (byDate.get(today) ?? 0) / 60;
  todaySessions = completedOnDate(records, today);

  return {
    exp,
    learnWords,
    reviewWords,
    learnCount,
    reviewCount,
    todayLearnWords,
    todayReviewWords,
    todayExp,
    focusMinutes,
    todayFocusMinutes,
    todaySessions,
    focusSessions,
    dailyGoalReached: todayLearnWords >= DAILY_LEARN_GOAL,
    dailyGoalRatio,
    dailyGoalRemaining: Math.max(0, DAILY_LEARN_GOAL - todayLearnWords),
    firstTimestamp,
    lastTimestamp,
    bodyReps,
    bodySets,
    bodyExp,
    bodyCount,
    todayBodyReps,
    todayBodySets,
    todayBodyExp,
    bodyByType,
    todayBodyByType,
  };
}

export interface DailyEntry {
  date: string;
  learnWords: number;
  reviewWords: number;
  learnCount: number;
  reviewCount: number;
  exp: number;
  /** 当日体修次数 */
  bodyReps: number;
  /** 当日体修组数 */
  bodySets: number;
  /** 当日体修经验 */
  bodyExp: number;
  /** 当日体修操作次数 */
  bodyCount: number;
}

/** 按自然日聚合，倒序（最近的在最前） */
export function dailyHistory(records: readonly TrainRecord[]): DailyEntry[] {
  const map = new Map<string, DailyEntry>();
  for (const r of records) {
    if (!IS_TEST && isTestRecord(r)) continue;
    let entry = map.get(r.date);
    if (!entry) {
      entry = {
        date: r.date,
        learnWords: 0,
        reviewWords: 0,
        learnCount: 0,
        reviewCount: 0,
        exp: 0,
        bodyReps: 0,
        bodySets: 0,
        bodyExp: 0,
        bodyCount: 0,
      };
      map.set(r.date, entry);
    }
    if (r.type === "learn") {
      entry.learnWords += r.words;
      entry.learnCount += 1;
    } else if (r.type === "review") {
      entry.reviewWords += r.words;
      entry.reviewCount += 1;
    } else if (isBodyActionType(r.type)) {
      entry.bodyReps += r.words;
      entry.bodySets += setsForRecord(r);
      entry.bodyExp += r.exp;
      entry.bodyCount += 1;
    }
    entry.exp += r.exp;
  }
  return [...map.values()].sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : 0,
  );
}

/** 在给定日期 key 上加减天数（按自然日，不受夏令时影响） */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number) as [number, number, number];
  const dt = new Date(y, m - 1, d + deltaDays, 12, 0, 0, 0);
  return localDateKey(dt);
}

/**
 * 连续修炼天数（自然日）。
 * 当天学习、复习或体修至少完成一次即算修炼一天；若今天尚未修炼，则从昨天往前计算，
 * 这样在当天还没开始修炼时不会把连续天数清零。
 */
export function computeStreak(
  records: readonly TrainRecord[],
  today = localDateKey(),
): number {
  if (records.length === 0) return 0;
  const days = activeDates(records);
  let cursor = days.has(today) ? today : shiftDateKey(today, -1);
  let streak = 0;
  while (days.has(cursor)) {
    streak += 1;
    cursor = shiftDateKey(cursor, -1);
  }
  return streak;
}

/** 历史上修炼过的总天数 */
export function totalActiveDays(records: readonly TrainRecord[]): number {
  return activeDates(records).size;
}

function activeDates(records: readonly TrainRecord[]): Set<string> {
  const days = new Set(
    [...focusSecondsByDate(records)]
      .filter(([, seconds]) => seconds > 0)
      .map(([date]) => date),
  );
  for (const record of records)
    if (!isTestRecord(record) && record.focusSeconds === undefined)
      days.add(record.date);
  return days;
}
