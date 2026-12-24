import {
  focusSecondsOf,
  isCompletedFocus,
  localDateKey,
  type TrainRecord,
} from "./records";
export interface FocusSlice {
  date: string;
  seconds: number;
  hour: number;
}
/** 将真实专注时段拆到自然日/小时；暂停时段从未进入记录。 */
export function focusSlices(record: TrainRecord): FocusSlice[] {
  const seconds = focusSecondsOf(record);
  if (seconds <= 0) return [];
  if (record.focusSeconds === undefined)
    return [
      {
        date: record.date,
        seconds,
        hour: new Date(record.timestamp).getHours(),
      },
    ];
  const segments = record.focusSegments?.length
    ? record.focusSegments
    : [{ start: record.timestamp, end: record.timestamp + seconds * 1000 }];
  const result: FocusSlice[] = [];
  const total = segments.reduce((n, s) => n + (s.end - s.start) / 1000, 0),
    scale = total > 0 ? seconds / total : 1;
  for (const segment of segments) {
    let start = segment.start;
    while (start < segment.end) {
      const d = new Date(start),
        next = new Date(start);
      next.setHours(d.getHours() + 1, 0, 0, 0);
      let end = Math.min(segment.end, next.getTime());
      if (end <= start) end = Math.min(segment.end, start + 3600000);
      result.push({
        date: localDateKey(start),
        hour: d.getHours(),
        seconds: ((end - start) / 1000) * scale,
      });
      start = end;
    }
  }
  return result;
}
export function focusSecondsByDate(
  records: readonly TrainRecord[],
): Map<string, number> {
  const map = new Map<string, number>();
  for (const record of records)
    for (const s of focusSlices(record))
      map.set(s.date, (map.get(s.date) ?? 0) + s.seconds);
  return map;
}
export function completedOnDate(
  records: readonly TrainRecord[],
  date: string,
): number {
  return records.filter(
    (r) =>
      isCompletedFocus(r) &&
      (r.endedAt ? localDateKey(r.endedAt - 1) : r.date) === date,
  ).length;
}
export function studyDayKey(now = Date.now()): string {
  return localDateKey(now);
}
export function weekStartKey(date = localDateKey()): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDateKey(d);
}
export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  return localDateKey(d);
}
export function secondsInWeek(
  records: readonly TrainRecord[],
  start: string,
): number {
  const end = shiftDate(start, 7);
  let n = 0;
  for (const [date, seconds] of focusSecondsByDate(records))
    if (date >= start && date < end) n += seconds;
  return Math.round(n);
}
export function formatStudyTime(seconds: number): string {
  if (seconds < 60) return `${Math.floor(seconds)}秒`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60
    ? `${minutes}分钟`
    : `${Math.floor(minutes / 60)}小时${minutes % 60 ? `${minutes % 60}分钟` : ""}`;
}
