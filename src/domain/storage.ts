import {
  loadStudySettings,
  normalizeStudySettings,
  saveStudySettings,
  STUDY_SETTINGS_KEY,
  type StudySettings,
} from "./studySettings";
import { stripRetiredRecordFields } from "./retiredData";
import {
  CORRUPT_BACKUP_KEY,
  SAVE_APP_ID,
  SAVE_VERSION,
  STORAGE_KEY as VARIANT_STORAGE_KEY,
} from "../config/variant";
import { FINAL_EXP } from "../data/realms";
import { migrateSave } from "./migrations";
import { mirrorSaveToAccount, restoreSaveFromAccount } from "./accountStore";
import { detectPromotion, levelForExp, isAscended } from "./realm";
import {
  ACTIONS,
  MAX_RECORD_WORDS,
  expFor,
  focusFields,
  isActionType,
  type TrainRecord,
} from "./records";
import { computeStreak, computeTotals, dailyHistory } from "./stats";

export { SAVE_APP_ID, SAVE_VERSION };
/** 本地存储 key，按应用变体隔离 */
export const STORAGE_KEY = VARIANT_STORAGE_KEY;
/** 存档记录条数上限，避免导入超大文件把浏览器卡死 */
export const MAX_RECORDS = 200_000;

/** 导出文件结构 */
/** 存档摘要：既用于导出，也用于导入时的交叉校验 */
export interface SaveSummary {
  exp: number;
  levelIndex: number;
  levelName: string;
  learnWords: number;
  reviewWords: number;
  learnCount: number;
  reviewCount: number;
  streak: number;
  activeDays: number;
  finalExp: number;
  ascended: boolean;
}

export interface SaveFile {
  app: typeof SAVE_APP_ID;
  version: typeof SAVE_VERSION;
  exportedAt: string;
  summary: SaveSummary;
  records: TrainRecord[];
  settings?: StudySettings;
}

export function buildSummary(
  records: readonly TrainRecord[],
  today?: string,
): SaveSummary {
  const totals = computeTotals(records, today);
  const level = levelForExp(totals.exp);
  return {
    exp: totals.exp,
    levelIndex: level.index,
    levelName: [level.major, level.stage, level.name, level.detail]
      .filter(Boolean)
      .join(" · "),
    learnWords: totals.learnWords,
    reviewWords: totals.reviewWords,
    learnCount: totals.learnCount,
    reviewCount: totals.reviewCount,
    streak: computeStreak(records, today),
    activeDays: dailyHistory(records).length,
    finalExp: FINAL_EXP,
    ascended: isAscended(totals.exp),
  };
}

export function buildSaveFile(
  records: readonly TrainRecord[],
  now: Date = new Date(),
): SaveFile {
  return {
    app: SAVE_APP_ID,
    version: SAVE_VERSION,
    exportedAt: now.toISOString(),
    settings: loadStudySettings(),
    summary: buildSummary(records),
    records: records
      .map(stripRetiredRecordFields)
      .sort((a, b) => a.timestamp - b.timestamp),
  };
}

export function serializeSave(records: readonly TrainRecord[]): string {
  return JSON.stringify(buildSaveFile(records), null, 2);
}

export type ImportResult =
  | {
      ok: true;
      records: TrainRecord[];
      warnings: string[];
      settings?: StudySettings;
    }
  | { ok: false; errors: string[] };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateKey(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
  return (
    dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
  );
}

/**
 * 校验并解析导入存档。
 * 逐项检查数据结构、经验记录与境界计算，任何一处不合法都拒绝整份存档，
 * 避免错误存档破坏已有进度。
 */
export function parseSaveFile(raw: unknown, today?: string): ImportResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["存档内容不是合法的对象（应为 JSON 对象）"] };
  }
  const obj = raw as Record<string, unknown>;

  if (obj.app !== SAVE_APP_ID) {
    errors.push(
      `存档标识不匹配：期望 "${SAVE_APP_ID}"，实际 ${JSON.stringify(obj.app)}`,
    );
  }
  // 先跑迁移：老版本存档会被逐级升级，而不是被判为非法
  const migration = migrateSave(obj);
  if (!migration.ok) {
    errors.push(migration.error);
  }
  const migrated = migration.ok ? migration.value : null;
  if (migrated && migrated.applied.length > 0) {
    warnings.push(
      `存档已从 v${migrated.applied[0]} 自动升级到 v${SAVE_VERSION}（执行了 ${migrated.applied.length} 步迁移）`,
    );
  }
  const effective = migrated?.save ?? obj;
  if (!Array.isArray(effective.records)) {
    errors.push("缺少 records 数组");
    return { ok: false, errors };
  }
  const rawRecords = effective.records as unknown[];
  if (rawRecords.length > MAX_RECORDS) {
    errors.push(`记录条数 ${rawRecords.length} 超出上限 ${MAX_RECORDS}`);
  }

  const records: TrainRecord[] = [];
  const seenIds = new Set<string>();

  rawRecords.slice(0, MAX_RECORDS).forEach((item, i) => {
    const at = `第 ${i + 1} 条记录`;
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      errors.push(`${at}：不是对象`);
      return;
    }
    const r = item as Record<string, unknown>;

    if (typeof r.id !== "string" || r.id.length === 0 || r.id.length > 128) {
      errors.push(`${at}：id 非法`);
      return;
    }
    if (seenIds.has(r.id)) {
      errors.push(`${at}：id 重复（${r.id}）`);
      return;
    }
    if (!isActionType(r.type)) {
      errors.push(
        `${at}：type 必须是 learn / review / pullup / pushup / crunch / twist 之一，实际 ${JSON.stringify(r.type)}`,
      );
      return;
    }
    if (typeof r.date !== "string" || !isValidDateKey(r.date)) {
      errors.push(
        `${at}：date 非法（应为 YYYY-MM-DD 的真实日期），实际 ${JSON.stringify(r.date)}`,
      );
      return;
    }
    if (
      typeof r.timestamp !== "number" ||
      !Number.isFinite(r.timestamp) ||
      r.timestamp <= 0
    ) {
      errors.push(`${at}：timestamp 非法`);
      return;
    }
    const focus = focusFields(r);
    if (!focus.ok) {
      errors.push(`${at}：${focus.error}`);
      return;
    }
    const zeroFocus =
      r.type === "custom" &&
      r.focusCompleted === false &&
      typeof r.focusSeconds === "number" &&
      r.focusSeconds > 0 &&
      r.words === 0 &&
      r.exp === 0 &&
      r.expPerWord === 1 &&
      r.unit === "点";
    if (
      typeof r.words !== "number" ||
      !Number.isInteger(r.words) ||
      (r.words <= 0 && !zeroFocus) ||
      r.words > MAX_RECORD_WORDS
    ) {
      errors.push(
        `第 ${i + 1} 条记录：words 必须是 1 ~ ${MAX_RECORD_WORDS} 的整数，实际 ${JSON.stringify(r.words)}`,
      );
      return;
    }
    // 自定义项目：名称与每次经验一起存进记录，单独校验
    if (r.type === "custom") {
      if (
        typeof r.label !== "string" ||
        r.label.trim().length === 0 ||
        r.label.length > 24
      ) {
        errors.push(`${at}：自定义项目的名称非法`);
        return;
      }
      if (
        typeof r.expPerWord !== "number" ||
        !Number.isInteger(r.expPerWord) ||
        r.expPerWord <= 0 ||
        r.expPerWord > MAX_RECORD_WORDS
      ) {
        errors.push(`${at}：自定义项目的每次经验非法`);
        return;
      }
      const expectedCustom = r.words * r.expPerWord;
      if (r.exp !== expectedCustom) {
        errors.push(
          `${at}：自定义项目经验不符，${r.words} 次 × ${r.expPerWord} 应为 ${expectedCustom}，实际 ${JSON.stringify(r.exp)}`,
        );
        return;
      }
      seenIds.add(r.id);
      records.push({
        ...focus.fields,
        id: r.id,
        date: r.date,
        timestamp: r.timestamp,
        type: r.type,
        words: r.words,
        exp: r.exp,
        label: r.label.trim(),
        expPerWord: r.expPerWord,
        unit: typeof r.unit === "string" ? r.unit.slice(0, 4) : "次",
      });
      return;
    }
    // 经验必须严格等于「单词数 × 每个单词的经验」，一个词都不能凭空多出来
    const expectedExp = expFor(r.type, r.words);
    if (r.exp !== expectedExp) {
      errors.push(
        `${at}：经验与「${ACTIONS[r.type].label}每词 ${ACTIONS[r.type].expPerWord} EXP」不符，${r.words} 词应为 ${expectedExp} EXP，实际 ${JSON.stringify(r.exp)}`,
      );
      return;
    }

    seenIds.add(r.id);
    records.push({
      id: r.id,
      date: r.date,
      timestamp: r.timestamp,
      type: r.type,
      words: r.words,
      exp: r.exp,
    });
  });

  if (errors.length > 0) return { ok: false, errors };

  records.sort(
    (a, b) =>
      a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  // 交叉校验存档自带的 summary 与依据记录重新计算的结果
  const recomputed = buildSummary(records, today);
  const declared = effective.summary;
  if (declared !== undefined) {
    if (
      declared === null ||
      typeof declared !== "object" ||
      Array.isArray(declared)
    ) {
      errors.push("summary 字段不是合法对象");
    } else {
      const d = declared as Record<string, unknown>;
      // levelIndex 依赖境界表：新增境界后序号会整体后移，不能当作篡改证据。
      // exp / 词数由记录直接算出，与境界表无关，仍然是硬校验。
      const criticalKeys: (keyof SaveSummary)[] = [
        "exp",
        "learnWords",
        "reviewWords",
      ];
      for (const key of criticalKeys) {
        if (d[key] === undefined) continue;
        const legacyValue =
          key === "exp"
            ? records.reduce((n, r) => n + r.exp, 0)
            : key === "learnWords"
              ? records
                  .filter((r) => r.type === "learn")
                  .reduce((n, r) => n + r.words, 0)
              : records
                  .filter((r) => r.type === "review")
                  .reduce((n, r) => n + r.words, 0);
        if (d[key] !== recomputed[key] && d[key] !== legacyValue) {
          errors.push(
            `summary.${key} 与记录计算结果不一致：存档为 ${JSON.stringify(d[key])}，由记录计算得 ${JSON.stringify(recomputed[key])}`,
          );
        }
      }
      if (d.finalExp !== undefined && d.finalExp !== FINAL_EXP) {
        // 境界体系换过（万相 → 斗破），旧存档的终点经验自然不同。
        // 这不是数据损坏，只提示一句，不能因此拒绝整份存档。
        warnings.push(
          `存档记录的终点经验是 ${JSON.stringify(d.finalExp)}，当前版本为 ${FINAL_EXP}（境界体系已扩充），已按当前版本计算`,
        );
      }
      if (
        d.streak !== undefined &&
        isFiniteNumber(d.streak) &&
        d.streak !== recomputed.streak
      ) {
        // 连续天数依赖「今天」，跨天导入时允许不一致，仅提示
        warnings.push(
          `连续修炼天数与当前日期重新计算结果不同（存档 ${d.streak}，现为 ${recomputed.streak}），已按记录重新计算`,
        );
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  // 境界计算的健全性检查：经验必须能推导出连续、不跳级的境界
  const totals = computeTotals(records, today);
  const promotion = detectPromotion(0, totals.exp);
  if (promotion.toIndex < 0) {
    errors.push("境界推导失败：记录的经验无法映射到任何境界");
    return { ok: false, errors };
  }
  if (totals.exp > FINAL_EXP) {
    warnings.push(
      `累计经验 ${totals.exp} 已超过体系终点 ${FINAL_EXP}，境界停留在斗帝`,
    );
  }

  return {
    ok: true,
    records,
    warnings,
    ...(effective.settings && typeof effective.settings === "object"
      ? { settings: normalizeStudySettings(effective.settings) }
      : {}),
  };
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** 校验通过的可导入存档（供 UI 使用） */
export function importFromText(text: string, today?: string): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, errors: [`JSON 解析失败：${(err as Error).message}`] };
  }
  return parseSaveFile(parsed, today);
}

// ───────────────────────────── 本地持久化 ─────────────────────────────

export interface LoadOutcome {
  records: TrainRecord[];
  /** 本地是否真的存过一份存档（区分「从没存过」和「存了一个空进度」） */
  hadSave?: boolean;
  /** 本地存档损坏时的提示 */
  error?: string;
  /** 是否保留了一份可抢救的原始副本 */
  hasCorruptBackup?: boolean;
  /** 载入时是否执行过版本迁移 */
  migratedFrom?: number;
}

/** 从 localStorage 载入；损坏时返回空进度而不是抛错，保证应用仍可使用 */
export function loadFromStorage(
  storage: Storage | undefined = safeStorage(),
): LoadOutcome {
  if (!storage) return { records: [], hadSave: false };
  // 主存档不在、但账号下还有副本：先把主存档补回来（换账号 / 误清后的兜底）
  restoreSaveFromAccount(storage);
  let text: string | null = null;
  try {
    text = storage.getItem(STORAGE_KEY);
  } catch {
    return { records: [], hadSave: false };
  }
  if (!text) return { records: [], hadSave: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    backupCorrupted(text, storage);
    return {
      records: [],
      hadSave: true,
      hasCorruptBackup: true,
      error:
        "本地存档已损坏（无法解析）。原始内容已另存一份，可到「存档 → 数据抢救」尝试恢复。",
    };
  }

  // 本地存档允许只存 records 数组，或完整 SaveFile
  const candidate = Array.isArray(parsed)
    ? { app: SAVE_APP_ID, version: SAVE_VERSION, records: parsed }
    : parsed;

  // 先尝试迁移 + 严格校验
  const result = parseSaveFile(candidate);
  if (result.ok) {
    if (result.settings && !storage.getItem(STUDY_SETTINGS_KEY))
      saveStudySettings(result.settings, storage);
    const migratedFrom = readVersion(candidate);
    return {
      records: result.records,
      hadSave: true,
      migratedFrom:
        migratedFrom !== undefined && migratedFrom < SAVE_VERSION
          ? migratedFrom
          : undefined,
    };
  }

  // 严格校验没过：如果只是版本旧，迁移已经在上一步处理过，这里说明确实有问题
  backupCorrupted(text, storage);
  return {
    records: [],
    hadSave: true,
    hasCorruptBackup: true,
    error: `本地存档校验未通过：${result.errors[0]}。原始内容已另存一份，可到「存档 → 数据抢救」尝试恢复。`,
  };
}

function readVersion(candidate: unknown): number | undefined {
  if (candidate === null || typeof candidate !== "object") return undefined;
  const v = (candidate as Record<string, unknown>).version;
  return typeof v === "number" && Number.isInteger(v) ? v : undefined;
}

/** 把损坏的原始存档另存一份，避免用户彻底失去恢复的可能 */
function backupCorrupted(raw: string, storage: Storage): void {
  try {
    storage.setItem(CORRUPT_BACKUP_KEY, raw);
  } catch {
    /* 配额不足时忽略 */
  }
}

export function saveToStorage(
  records: readonly TrainRecord[],
  storage: Storage | undefined = safeStorage(),
): void {
  if (!storage) return;
  try {
    const payload = {
      app: SAVE_APP_ID,
      version: SAVE_VERSION,
      records,
      settings: loadStudySettings(storage),
    };
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    // 账号存在时，同一份进度再写一份到该账号的 key 下
    mirrorSaveToAccount(payload, storage);
  } catch {
    // 存储配额不足等场景：静默失败，不阻塞交互
  }
}

export function clearStorage(
  storage: Storage | undefined = safeStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

function safeStorage(): Storage | undefined {
  try {
    if (typeof window === "undefined" || !window.localStorage) return undefined;
    return window.localStorage;
  } catch {
    return undefined;
  }
}
