/**
 * 修行录用的专注统计：全部从记录里现算，不额外存状态。
 *
 * 只统计「番茄钟」记录（type=custom 且 unit=分钟），
 * 旧的快速记录（按次）不计入时长，避免把背单词的词数混进分钟数。
 */

import {
  focusSecondsOf,
  isCompletedFocus,
  localDateKey,
  type TrainRecord,
} from "./records";
import { completedOnDate, focusSecondsByDate, focusSlices } from "./focusTime";
import { categoryFor, type StudySettings } from "./studySettings";

export interface FocusDay {
  date: string;
  /** 周几（周一为 1） */
  weekday: number;
  label: string;
  minutes: number;
}

export interface CategorySlice {
  label: string;
  minutes: number;
  /** 0..1 */
  share: number;
}

export interface FocusPeriod {
  label: string;
  range?: string;
  minutes: number;
}

export function calendarFocus(byDate: ReadonlyMap<string, number>, today: string) {
  const [year, month] = today.split("-").map(Number) as [number, number];
  const lastDay = new Date(year, month, 0).getDate();
  const weeks: FocusPeriod[] = [1, 8, 15, 22].map((first, index) => ({
    label: `第${index + 1}周`,
    range: `${month}/${first}–${month}/${index === 3 ? lastDay : first + 6}`,
    minutes: 0,
  }));
  const months: FocusPeriod[] = Array.from({ length: month }, (_, index) => ({
    label: `${index + 1}月`,
    minutes: 0,
  }));
  for (const [date, minutes] of byDate) {
    if (date.slice(0, 4) !== today.slice(0, 4) || date > today) continue;
    const [, atMonth, atDay] = date.split("-").map(Number);
    const monthBucket = months[(atMonth ?? 0) - 1];
    if (monthBucket) monthBucket.minutes += minutes;
    if (atMonth === month && atDay) weeks[Math.min(3, Math.floor((atDay - 1) / 7))]!.minutes += minutes;
  }
  return { year, month, weeks, months };
}

const WEEK_LABEL = ["", "一", "二", "三", "四", "五", "六", "日"];

function minutesOf(record: TrainRecord): number {
  return focusSecondsOf(record) / 60;
}

function dateOf(key: string): Date {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12);
}

function shift(key: string, days: number): string {
  const d = dateOf(key);
  d.setDate(d.getDate() + days);
  return localDateKey(d.getTime());
}

/** 把记录按天汇总成分钟数 */
export function minutesByDate(
  records: readonly TrainRecord[],
): Map<string, number> {
  return new Map(
    [...focusSecondsByDate(records)].map(([date, seconds]) => [
      date,
      seconds / 60,
    ]),
  );
}

export interface FocusSummary {
  totalMinutes: number;
  totalSessions: number;
  todayMinutes: number;
  weekMinutes: number;
  monthMinutes: number;
  activeDays: number;
  /** 最长连续天数 */
  bestStreak: number;
  /** 最近 7 天（含今天），周在前 */
  last7: FocusDay[];
  categories: CategorySlice[];
  /** 所有可选分类（含零时长）与仍有记录的旧分类，不合并为“其他”。 */
  categoryDetails: CategorySlice[];
  calendar: ReturnType<typeof calendarFocus>;
  /** 近 30 天里最好的一天 */
  bestDay: { date: string; minutes: number } | null;
  /** 24 小时分布：几点在修炼（按每次番茄钟的开始时间算） */
  hourHistogram: number[];
  /** 今天完成了几轮番茄钟 */
  todaySessions: number;
  /** 平均每天多少分钟（按有记录的天数） */
  dailyAverage: number;
}

/** 连续天数（按有专注记录的自然日算） */
function streaks(
  dates: Set<string>,
  today: string,
): { current: number; best: number } {
  let run = 0;
  let cursor = today;
  // 当前连续：从今天往回数，允许今天还没开始
  let current = 0;
  if (!dates.has(cursor)) cursor = shift(today, -1);
  while (dates.has(cursor)) {
    current += 1;
    cursor = shift(cursor, -1);
  }
  // 历史最长：把所有日期排序后扫一遍
  const sorted = [...dates].sort();
  let prev: string | null = null;
  let bestRun = 0;
  for (const date of sorted) {
    if (prev && shift(prev, 1) === date) run += 1;
    else run = 1;
    bestRun = Math.max(bestRun, run);
    prev = date;
  }

  return { current, best: bestRun };
}

export function focusSummary(
  records: readonly TrainRecord[],
  today = localDateKey(),
  settings?: StudySettings,
): FocusSummary {
  const byDate = minutesByDate(records);
  const dates = new Set(
    [...byDate.keys()].filter((d) => (byDate.get(d) ?? 0) > 0),
  );
  const totalMinutes = [...byDate.values()].reduce((sum, v) => sum + v, 0);
  const totalSessions = records.filter(isCompletedFocus).length;

  const weekStart = shift(today, -((dateOf(today).getDay() + 6) % 7));
  const monthPrefix = today.slice(0, 7);
  let weekMinutes = 0;
  let monthMinutes = 0;
  for (const [date, minutes] of byDate) {
    if (date >= weekStart && date <= today) weekMinutes += minutes;
    if (date.startsWith(monthPrefix) && date <= today) monthMinutes += minutes;
  }

  const last7: FocusDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = shift(today, i - 6);
    const d = dateOf(date);
    const weekday = d.getDay() === 0 ? 7 : d.getDay();
    return {
      date,
      weekday,
      label: WEEK_LABEL[weekday] ?? "",
      minutes: byDate.get(date) ?? 0,
    };
  });

  const byLabel = new Map<string, number>();
  for (const record of records) {
    const minutes = minutesOf(record);
    if (!minutes) continue;
    const label =
      (settings ? categoryFor(record, settings)?.name : undefined) ??
      record.label?.trim() ??
      "未分类";
    byLabel.set(label, (byLabel.get(label) ?? 0) + minutes);
  }
  const ranked = [...byLabel.entries()]
    .map(([label, minutes]) => ({
      label,
      minutes,
      share: totalMinutes ? minutes / totalMinutes : 0,
    }))
    .sort((a, b) => b.minutes - a.minutes);
  // 最多留 5 段，其余合并成「其他」——切片太多反而看不清
  const categories: CategorySlice[] =
    ranked.length <= 5
      ? ranked
      : [
          ...ranked.slice(0, 4),
          {
            label: "其他",
            minutes: ranked
              .slice(4)
              .reduce((sum, item) => sum + item.minutes, 0),
            share: ranked.slice(4).reduce((sum, item) => sum + item.share, 0),
          },
        ];
  const activeLabels = settings
    ? [...settings.categories].filter(c => !c.archived).sort((a,b)=>a.order-b.order || a.id.localeCompare(b.id)).map(c=>c.name)
    : [];
  const categoryDetails = [
    ...activeLabels.map(label=>({label,minutes:byLabel.get(label)??0,share:totalMinutes?(byLabel.get(label)??0)/totalMinutes:0})),
    ...ranked.filter(c=>!activeLabels.includes(c.label)),
  ];

  const hourHistogram = Array.from({ length: 24 }, () => 0);
  const todaySessions = completedOnDate(records, today);
  for (const record of records) {
    const minutes = minutesOf(record);
    if (!minutes) continue;
    for (const part of focusSlices(record))
      hourHistogram[part.hour] =
        (hourHistogram[part.hour] ?? 0) + part.seconds / 60;
  }

  let bestDay: { date: string; minutes: number } | null = null;
  for (const day of last7) {
    if (!bestDay || day.minutes > bestDay.minutes)
      bestDay = { date: day.date, minutes: day.minutes };
  }

  const streakInfo = streaks(dates, today);
  return {
    totalMinutes,
    totalSessions,
    todayMinutes: byDate.get(today) ?? 0,
    weekMinutes,
    monthMinutes,
    activeDays: dates.size,
    bestStreak: streakInfo.best,
    last7,
    categories,
    categoryDetails,
    hourHistogram,
    todaySessions,
    dailyAverage: dates.size ? Math.round(totalMinutes / dates.size) : 0,
    calendar: calendarFocus(byDate, today),
    bestDay: bestDay && bestDay.minutes > 0 ? bestDay : null,
  };
}
