import { STORAGE_KEY } from "../config/variant";
import { focusSecondsByDate, completedOnDate, shiftDate } from "./focusTime";
import { FOCUS_MAX_MINUTES, localDateKey, type TrainRecord } from "./records";
export const STUDY_SETTINGS_KEY = `${STORAGE_KEY}/study-settings`;
export const STUDY_SETTINGS_EVENT = "realm-study-settings-change";
export interface StudyCategory {
  id: string;
  name: string;
  aliases: string[];
  archived: boolean;
  order: number;
  updatedAt: number;
}
export interface StudyGoal {
  kind: "minutes" | "sessions";
  target: number;
  updatedAt: number;
}
export interface StudyPlan {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  kind: "minutes" | "sessions";
  dailyTarget: number;
  updatedAt: number;
  removed?: true;
}
export interface DailyStudyPlan {
  id: string;
  title: string;
  date: string;
  startTime?: string;
  categoryId: string;
  categoryName: string;
  minutes: number;
  updatedAt: number;
  removed?: true;
}
export interface StudySettings {
  version: 1;
  /** 初始分类已迁移；删除预设后不会再次自动补回。 */
  categoryPresetVersion?: 1;
  categories: StudyCategory[];
  dailyGoal: StudyGoal;
  plan: StudyPlan | null;
  planUpdatedAt: number;
  agreements?: StudyPlan[];
  dailyPlans?: DailyStudyPlan[];
}
const validDate = (v: unknown): v is string =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  localDateKey(new Date(`${v}T12:00:00`)) === v;

export function scheduledDay(date: string, today = localDateKey()): boolean {
  return validDate(date) && date >= today && date <= shiftDate(today, 2);
}

export function validPlanStartTime(value: unknown): value is string {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function dailyPlansForDate(plans: readonly DailyStudyPlan[] | undefined, date: string): DailyStudyPlan[] {
  return (plans ?? [])
    .filter(plan => !plan.removed && plan.date === date)
    .sort((left, right) => (left.startTime ?? "24:00").localeCompare(right.startTime ?? "24:00"));
}

export function calendarDaysBetween(start: string, end: string): number {
  return (Date.parse(end) - Date.parse(start)) / 86_400_000;
}

export function isDailyPlanId(id: string): boolean {
  return /^dayplan-[a-z0-9_-]{1,80}$/.test(id);
}

function pickLatest<T extends { updatedAt: number }>(x: T, y: T): T {
  if (x.updatedAt !== y.updatedAt) return x.updatedAt > y.updatedAt ? x : y;
  return JSON.stringify(x) >= JSON.stringify(y) ? x : y;
}

function mergeEntries<T extends { id: string; updatedAt: number }>(entries: readonly T[]): T[] {
  const byId = new Map<string, T>();
  for (const entry of entries) {
    const prior = byId.get(entry.id);
    byId.set(entry.id, prior ? pickLatest(prior, entry) : entry);
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function normalizeAgreement(raw: unknown): StudyPlan | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Partial<StudyPlan>;
  if (typeof p.id !== "string" || !p.id || p.id.length >= 128 ||
      typeof p.title !== "string" || !p.title.trim() || p.title.length > 48 ||
      !validDate(p.startDate) || !validDate(p.endDate) ||
      p.endDate < p.startDate || calendarDaysBetween(p.startDate, p.endDate) > 3659 ||
      (p.kind !== "minutes" && p.kind !== "sessions") ||
      !Number.isInteger(p.dailyTarget) || p.dailyTarget! < 1 ||
      p.dailyTarget! > (p.kind === "minutes" ? 1440 : 50)) return null;
  return {
    id: p.id, title: p.title.trim(), startDate: p.startDate, endDate: p.endDate,
    kind: p.kind, dailyTarget: p.dailyTarget!,
    updatedAt: Number.isFinite(p.updatedAt) ? p.updatedAt! : 0,
    ...(p.removed === true ? { removed: true } : {}),
  };
}

function normalizeDailyPlan(raw: unknown): DailyStudyPlan | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Partial<DailyStudyPlan>;
  if (typeof p.id !== "string" || !isDailyPlanId(p.id) ||
      typeof p.title !== "string" || !p.title.trim() || p.title.length > 24 ||
      !validDate(p.date) || typeof p.categoryId !== "string" || !p.categoryId ||
      p.categoryId.length > 128 || typeof p.categoryName !== "string" ||
      !p.categoryName.trim() || p.categoryName.length > 24 || !Number.isInteger(p.minutes) ||
      p.minutes! < 25 || p.minutes! > FOCUS_MAX_MINUTES || p.minutes! % 5 !== 0) return null;
  return {
    id: p.id, title: p.title.trim(), date: p.date, categoryId: p.categoryId,
    ...(validPlanStartTime(p.startTime) ? { startTime: p.startTime } : {}),
    categoryName: p.categoryName.trim(), minutes: p.minutes!,
    updatedAt: Number.isFinite(p.updatedAt) ? p.updatedAt! : 0,
    ...(p.removed === true ? { removed: true } : {}),
  };
}

function normalizedList<T extends { id: string; updatedAt: number }>(
  raw: unknown,
  normalize: (entry: unknown) => T | null,
): T[] {
  return Array.isArray(raw)
    ? mergeEntries(raw.map(normalize).filter((entry): entry is T => entry !== null))
    : [];
}
export function defaultStudySettings(): StudySettings {
  return {
    version: 1,
    categoryPresetVersion: 1,
    categories: [
      {
        id: "cat_pomodoro",
        name: "番茄钟",
        aliases: [],
        archived: false,
        order: 0,
        updatedAt: 0,
      },
      {
        id: "cat_default",
        name: "背单词",
        aliases: [],
        archived: false,
        order: 1,
        updatedAt: 0,
      },
    ],
    dailyGoal: { kind: "minutes", target: 45, updatedAt: 0 },
    plan: null,
    planUpdatedAt: 0,
  };
}
export function normalizeStudySettings(raw: unknown): StudySettings {
  const d = defaultStudySettings();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const seen = new Set<string>();
  if (Array.isArray(r.categories)) {
    // 旧上限200项加两项预设后仍须完整保留，不可在下次保存时截掉旧分类。
    d.categories = r.categories.slice(0, r.categoryPresetVersion === 1 ? 202 : 200).flatMap((v): StudyCategory[] => {
      if (
        !v ||
        typeof v.id !== "string" ||
        !v.id ||
        v.id.length > 128 ||
        seen.has(v.id) ||
        typeof v.name !== "string" ||
        !v.name.trim() ||
        v.name.length > 24
      )
        return [];
      seen.add(v.id);
      return [
        {
          id: v.id,
          name: v.name.trim(),
          aliases: Array.isArray(v.aliases)
            ? v.aliases
                .filter(
                  (x: unknown): x is string =>
                    typeof x === "string" && x.length <= 24,
                )
                .slice(0, 100)
            : [],
          archived: v.archived === true,
          order: Number.isFinite(v.order) ? v.order : 0,
          updatedAt: Number.isFinite(v.updatedAt)
            ? Math.max(0, v.updatedAt)
            : 0,
        },
      ];
    });
  }
  // 为已有存档补齐两项预设；原ID、改名、历史别名和删除状态均保留。
  if (r.categoryPresetVersion !== 1) {
    const presets = defaultStudySettings().categories;
    const first: string[] = [];
    for (const preset of presets) {
      let category = d.categories.find((c) => c.name === preset.name);
      if (!category && !d.categories.some((c) => c.id === preset.id && c.archived)) {
        let id = preset.id, suffix = 1;
        while (d.categories.some(c => c.id === id)) id = `${preset.id}_preset_${suffix++}`;
        category = { ...preset, id };
        d.categories.push(category);
      }
      if (category) first.push(category.id);
    }
    d.categories = [
      ...first.map((id) => d.categories.find((c) => c.id === id)!),
      ...d.categories.filter((c) => !first.includes(c.id)).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)),
    ].map((c, order) => ({ ...c, order }));
  }
  const g = r.dailyGoal as Partial<StudyGoal> | undefined;
  if (
    g &&
    ["minutes", "sessions"].includes(g.kind ?? "") &&
    Number.isInteger(g.target) &&
    g.target! > 0 &&
    g.target! <= (g.kind === "minutes" ? 1440 : 50)
  )
    d.dailyGoal = {
      kind: g.kind!,
      target: g.target!,
      updatedAt: Number.isFinite(g.updatedAt) ? g.updatedAt! : 0,
    };
  d.plan = normalizeAgreement(r.plan);
  d.planUpdatedAt =
    typeof r.planUpdatedAt === "number" && Number.isFinite(r.planUpdatedAt)
      ? Math.max(0, r.planUpdatedAt)
      : (d.plan?.updatedAt ?? 0);
  const agreements = normalizedList(r.agreements, normalizeAgreement);
  const dailyPlans = normalizedList(r.dailyPlans, normalizeDailyPlan);
  if (agreements.length) d.agreements = agreements;
  if (dailyPlans.length) d.dailyPlans = dailyPlans;
  return d;
}
export function loadStudySettings(storage?: Storage): StudySettings {
  try {
    const s = storage ?? window.localStorage,
      raw = s.getItem(STUDY_SETTINGS_KEY);
    if (raw) return normalizeStudySettings(JSON.parse(raw));
    const legacy = JSON.parse(s.getItem(`${STORAGE_KEY}/custom`) ?? "{}");
    if (Array.isArray(legacy.activities) && legacy.activities.length) {
      return normalizeStudySettings({
        ...defaultStudySettings(),
        categoryPresetVersion: undefined,
        categories: legacy.activities.map(
          (v: { id: string; name: string }, i: number) => ({
            ...v,
            aliases: [],
            archived: false,
            order: i,
            updatedAt: 0,
          }),
        ),
      });
    }
  } catch {
    /* local settings remain optional */
  }
  return defaultStudySettings();
}
export function saveStudySettings(
  settings: StudySettings,
  storage?: Storage,
): void {
  try {
    (storage ?? window.localStorage).setItem(
      STUDY_SETTINGS_KEY,
      JSON.stringify(normalizeStudySettings(settings)),
    );
    if (typeof window !== "undefined" && !storage)
      window.dispatchEvent(new Event(STUDY_SETTINGS_EVENT));
  } catch {
    /* UI stays usable */
  }
}
export function mergeStudySettings(
  a?: StudySettings,
  b?: StudySettings,
): StudySettings {
  if (!a) return normalizeStudySettings(b);
  if (!b) return normalizeStudySettings(a);
  const left = normalizeStudySettings(a),
    right = normalizeStudySettings(b),
    map = new Map<string, StudyCategory>();
  for (const c of [...left.categories, ...right.categories]) {
    const old = map.get(c.id);
    if (
      !old ||
      c.updatedAt > old.updatedAt ||
      (c.updatedAt === old.updatedAt && JSON.stringify(c) > JSON.stringify(old))
    )
      map.set(c.id, c);
  }
  const planSource =
    left.planUpdatedAt > right.planUpdatedAt
      ? left
      : left.planUpdatedAt < right.planUpdatedAt
        ? right
        : JSON.stringify(left.plan) >= JSON.stringify(right.plan)
          ? left
          : right;
  const agreements = mergeEntries([...(left.agreements ?? []), ...(right.agreements ?? [])]);
  const dailyPlans = mergeEntries([...(left.dailyPlans ?? []), ...(right.dailyPlans ?? [])]);
  return {
    version: 1,
    categoryPresetVersion: 1,
    categories: [...map.values()].sort(
      (x, y) => x.order - y.order || x.id.localeCompare(y.id),
    ),
    dailyGoal: pickLatest(left.dailyGoal, right.dailyGoal),
    plan: planSource.plan,
    planUpdatedAt: planSource.planUpdatedAt,
    ...(agreements.length ? { agreements } : {}),
    ...(dailyPlans.length ? { dailyPlans } : {}),
  };
}
export function categoryFor(
  record: TrainRecord,
  settings: StudySettings,
): StudyCategory | undefined {
  return (
    settings.categories.find((c) => c.id === record.categoryId) ??
    settings.categories.find(
      (c) => c.name === record.label || c.aliases.includes(record.label ?? ""),
    )
  );
}
export function goalProgress(
  records: readonly TrainRecord[],
  goal: Pick<StudyGoal, "kind" | "target">,
  date = localDateKey(),
): { value: number; target: number; done: boolean } {
  const value =
    goal.kind === "minutes"
      ? (focusSecondsByDate(records).get(date) ?? 0) / 60
      : completedOnDate(records, date);
  return { value, target: goal.target, done: value >= goal.target };
}
export function planProgress(
  records: readonly TrainRecord[],
  plan: StudyPlan,
  today = localDateKey(),
) {
  const seconds = focusSecondsByDate(records);
  let total = 0,
    days = 0,
    achievedDays = 0,
    elapsedDays = 0;
  const last = today < plan.endDate ? today : plan.endDate;
  for (
    let date = plan.startDate;
    date <= plan.endDate && days < 3660;
    date = shiftDate(date, 1)
  ) {
    days++;
    if (date <= last) {
      elapsedDays++;
      const n =
        plan.kind === "minutes"
          ? (seconds.get(date) ?? 0) / 60
          : completedOnDate(records, date);
      total += n;
      if (n >= plan.dailyTarget) achievedDays++;
    }
  }
  return {
    total,
    target: days * plan.dailyTarget,
    days,
    elapsedDays,
    achievedDays,
    done: total >= days * plan.dailyTarget,
    remainingDays: Math.max(0, days - elapsedDays),
  };
}
