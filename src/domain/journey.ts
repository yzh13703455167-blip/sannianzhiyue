import { morningEveningDays } from "./quests";
import { categoryFor, type StudySettings } from "./studySettings";
import { REALMS } from "../data/realms";
import { focusSecondsOf, isTestRecord, type TrainRecord } from "./records";
import { focusSecondsByDate, shiftDate } from "./focusTime";
export interface JourneyEntry {
  name: string;
  enteredAt: number;
  daysSpent: number;
  focusSeconds: number;
  from: string;
  index: number;
  mainCategory?: string;
}
export function cultivationJourney(
  records: readonly TrainRecord[],
  settings?: StudySettings,
): JourneyEntry[] {
  const real = records
    .filter((r) => !isTestRecord(r))
    .sort(
      (a, b) =>
        (a.endedAt ?? a.timestamp) - (b.endedAt ?? b.timestamp) ||
        a.id.localeCompare(b.id),
    );
  if (!real.length) return [];
  const milestones = REALMS.filter(
    (r, i) =>
      i > 0 &&
      (r.major !== REALMS[i - 1]!.major || r.stage !== REALMS[i - 1]!.stage),
  );
  const result: JourneyEntry[] = [];
  const categories = new Map<string, number>();
  let exp = 0,
    seconds = 0,
    lastAt = real.reduce((n, r) => Math.min(n, r.timestamp), Infinity),
    lastSeconds = 0,
    from = "斗之气",
    cursor = 0;
  for (const record of real) {
    exp += record.exp;
    seconds += focusSecondsOf(record);
    const category =
      (settings ? categoryFor(record, settings)?.name : undefined) ??
      record.label;
    if (category && focusSecondsOf(record) > 0)
      categories.set(
        category,
        (categories.get(category) ?? 0) + focusSecondsOf(record),
      );
    while (cursor < milestones.length && exp >= milestones[cursor]!.startExp) {
      const level = milestones[cursor++]!,
        at = record.endedAt ?? record.timestamp,
        name =
          level.stage === "半圣"
            ? "半圣"
            : level.stage === "九转巅峰"
              ? "九转斗尊巅峰"
              : level.major;
      result.push({
        name,
        enteredAt: at,
        daysSpent: Math.max(0, (at - lastAt) / 86400000),
        focusSeconds: Math.max(0, seconds - lastSeconds),
        from,
        index: level.index,
        mainCategory: [...categories].sort((a, b) => b[1] - a[1])[0]?.[0],
      });
      categories.clear();
      lastAt = at;
      lastSeconds = seconds;
      from = name;
    }
  }
  return result;
}
export interface StudyAchievement {
  id: string;
  title: string;
  desc: string;
  done: boolean;
  progress: number;
  target: number;
}
export function studyAchievements(
  records: readonly TrainRecord[],
): StudyAchievement[] {
  const focus = records.filter(
      (r) => !isTestRecord(r) && focusSecondsOf(r) > 0,
    ),
    seconds = focus.reduce((n, r) => n + focusSecondsOf(r), 0),
    days = [...focusSecondsByDate(focus)]
      .filter(([, s]) => s >= 60)
      .map(([d]) => d)
      .sort();
  let best = 0,
    run = 0,
    previous = "";
  for (const d of days) {
    run = previous && shiftDate(previous, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    previous = d;
  }
  const journey = cultivationJourney(records);
  const rows: [string, string, string, number, number][] = [
    [
      "first",
      "初次入定",
      "完成第一轮修炼",
      focus.filter((r) => r.focusCompleted ?? r.unit === "分钟").length,
      1,
    ],
    ["ten-hours", "积微成著", "累计专注10小时", seconds / 3600, 10],
    ["seven-days", "七日苦修", "连续7天留下至少1分钟的真实专注", best, 7],
    [
      "first-realm",
      "初破境关",
      "首次踏入斗者或更高境界",
      journey.some((x) => x.index >= 9) ? 1 : 0,
      1,
    ],
    ["hundred-hours", "百时淬炼", "累计专注100小时", seconds / 3600, 100],
    [
      "morning-evening",
      "晨钟暮鼓",
      "曾在同一天08:00前与20:00后完成修炼",
      morningEveningDays(records.filter((r) => !isTestRecord(r))).length,
      1,
    ],
  ];
  return rows.map(([id, title, desc, progress, target]) => ({
    id,
    title,
    desc,
    progress: Math.min(progress, target),
    target,
    done: progress >= target,
  }));
}
