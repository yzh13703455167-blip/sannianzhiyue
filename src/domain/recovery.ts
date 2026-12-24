/**
 * 应急抢救。
 *
 * 场景：本地存档因为某种意料之外的原因（结构变动、写入中断、浏览器异常）通不过严格校验。
 * 这时应用已经自动把原始内容留了一份副本，这里负责把它「尽力抢救」出来。
 *
 * 抢救原则：
 *  - **经验一律按单词数量重新计算**，不采信存档里写的 exp，因此它不能被用来刷进度；
 *  - 单词数量必须是正的 10 的倍数，上限有限制，防止构造夸张数值；
 *  - 单条记录不合法就丢弃这一条，不影响其它记录；
 *  - 全程不抛错，最坏情况返回 0 条并说明原因。
 */

import { CORRUPT_BACKUP_KEY } from "../config/variant";
import {
  ACTIONS,
  MAX_RECORD_WORDS,
  expFor,
  isActionType,
  localDateKey,
  type ActionType,
  type TrainRecord,
  focusFields,
} from "./records";

/** 单条记录允许的最大单词数（沿用统一上限） */
export const MAX_SALVAGE_WORDS = MAX_RECORD_WORDS;

export interface SalvageResult {
  records: TrainRecord[];
  /** 成功救回的条数 */
  kept: number;
  /** 丢弃的条数 */
  dropped: number;
  /** 丢弃原因统计，最多列出前几条 */
  notes: string[];
}

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function coerceType(value: unknown): ActionType | null {
  if (isActionType(value)) return value;
  if (value === "study" || value === "new" || value === "学习") return "learn";
  if (value === "relearn" || value === "复习" || value === "reviewing")
    return "review";
  // 体修的中文别名，方便抢救手写/改坏的存档
  if (value === "引体向上" || value === "pull-up" || value === "pull_up")
    return "pullup";
  if (value === "俯卧撑" || value === "push-up" || value === "push_up")
    return "pushup";
  if (value === "卷腹" || value === "situp" || value === "sit-up")
    return "crunch";
  if (
    value === "二头弯举" ||
    value === "弯举" ||
    value === "curl" ||
    value === "biceps"
  )
    return "curl";
  if (value === "胯下击掌" || value === "击掌" || value === "clap")
    return "clap";
  if (
    value === "俄罗斯转体" ||
    value === "russian twist" ||
    value === "russian_twist"
  )
    return "twist";
  return null;
}

const WORD_FIELDS = ["words", "count", "numWords", "wordCount"] as const;

function validWords(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value <= 0 || value > MAX_SALVAGE_WORDS) return null;
  return value;
}

/**
 * 取出这条记录对应多少个单词。
 * 字段存在但不合法时**直接放弃这一条**，而不是硬凑一个数值 ——
 * 抢救可以宽松，但不能凭空多算经验。
 * 只有在字段完全缺失时，才退而从 exp 反推（这是结构变更后的常见情况）。
 */
function coerceWords(
  entry: Record<string, unknown>,
  type: ActionType,
): number | null {
  const present = WORD_FIELDS.filter((key) => key in entry);
  if (present.length > 0) {
    for (const key of present) {
      const value = validWords(entry[key]);
      if (value !== null) return value;
    }
    return null;
  }

  const exp = entry.exp;
  const perWord = ACTIONS[type].expPerWord;
  if (typeof exp === "number" && Number.isFinite(exp) && exp > 0) {
    const words = Math.round(exp / perWord);
    return validWords(words);
  }
  return null;
}

function coerceTimestamp(
  entry: Record<string, unknown>,
): { timestamp: number; guessed: boolean } | null {
  const ts = entry.timestamp ?? entry.at ?? entry.time;
  if (
    typeof ts === "number" &&
    Number.isFinite(ts) &&
    ts > 0 &&
    ts < 4_102_444_800_000
  ) {
    return { timestamp: Math.floor(ts), guessed: false };
  }
  const date = entry.date;
  if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const parsed = Date.parse(`${date}T12:00:00`);
    if (Number.isFinite(parsed)) return { timestamp: parsed, guessed: true };
  }
  return null;
}

/**
 * 从任意形状的数据里尽力捞回记录。
 * 输入可以是 { records: [...] }，也可以直接是数组。
 */
export function salvageRecords(raw: unknown): SalvageResult {
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (isObject(raw) && Array.isArray(raw.records)) list = raw.records;
  else {
    return {
      records: [],
      kept: 0,
      dropped: 0,
      notes: ["内容里找不到记录数组（records）"],
    };
  }

  const records: TrainRecord[] = [];
  const seenIds = new Set<string>();
  const notes: string[] = [];
  let dropped = 0;
  let counter = 0;

  for (const item of list) {
    if (!isObject(item)) {
      dropped += 1;
      if (notes.length < 5) notes.push("跳过一条不是对象的记录");
      continue;
    }

    const type = coerceType(item.type);
    if (!type) {
      dropped += 1;
      if (notes.length < 5)
        notes.push(
          `跳过一条操作类型无法识别的记录（type=${JSON.stringify(item.type)}）`,
        );
      continue;
    }

    const zeroFocus =
      type === "custom" &&
      item.words === 0 &&
      item.exp === 0 &&
      item.focusCompleted === false &&
      Number(item.focusSeconds) > 0 &&
      focusFields(item).ok;
    const words = zeroFocus ? 0 : coerceWords(item, type);
    if (words === null) {
      dropped += 1;
      if (notes.length < 5) notes.push("跳过一条推不出单词数量的记录");
      continue;
    }

    const time = coerceTimestamp(item);
    if (!time) {
      dropped += 1;
      if (notes.length < 5) notes.push("跳过一条没有可用时间戳/日期的记录");
      continue;
    }

    const rawId =
      typeof item.id === "string" && item.id.length > 0 && item.id.length <= 128
        ? item.id
        : null;
    let id =
      rawId ?? `salvaged-${time.timestamp.toString(36)}-${(counter += 1)}`;
    if (seenIds.has(id)) {
      id = `salvaged-${time.timestamp.toString(36)}-${(counter += 1)}-dup`;
    }
    seenIds.add(id);

    if (
      type === "custom" &&
      (typeof item.label !== "string" ||
        !item.label.trim() ||
        !Number.isInteger(item.expPerWord) ||
        (item.expPerWord as number) <= 0 ||
        (item.expPerWord as number) > MAX_RECORD_WORDS)
    ) {
      dropped++;
      continue;
    }
    records.push({
      ...(focusFields(item).ok
        ? (focusFields(item) as { ok: true; fields: Partial<TrainRecord> })
            .fields
        : {}),
      ...(type === "custom"
        ? {
            label: (item.label as string).trim().slice(0, 24),
            expPerWord: item.expPerWord as number,
            unit: typeof item.unit === "string" ? item.unit.slice(0, 4) : "次",
          }
        : {}),
      id,
      date: localDateKey(time.timestamp),
      timestamp: time.timestamp,
      type,
      words,
      // 关键：经验一律重算，不采信存档里的值
      exp:
        type === "custom"
          ? words * (item.expPerWord as number)
          : expFor(type, words),
    });
  }

  records.sort((a, b) => a.timestamp - b.timestamp);
  return { records, kept: records.length, dropped, notes };
}

// ───────────────────────── 损坏存档副本的读取 ─────────────────────────

/** 读取应用自动保留的损坏存档副本（没有则返回 null） */
export function getCorruptBackup(storage?: Storage): string | null {
  const store = storage ?? safeStorage();
  if (!store) return null;
  try {
    return store.getItem(CORRUPT_BACKUP_KEY);
  } catch {
    return null;
  }
}

export function clearCorruptBackup(storage?: Storage): void {
  const store = storage ?? safeStorage();
  try {
    store?.removeItem(CORRUPT_BACKUP_KEY);
  } catch {
    /* ignore */
  }
}

/** 对损坏副本做一次抢救 */
export function salvageCorruptBackup(storage?: Storage): SalvageResult | null {
  const raw = getCorruptBackup(storage);
  if (!raw) return null;
  try {
    return salvageRecords(JSON.parse(raw));
  } catch {
    return {
      records: [],
      kept: 0,
      dropped: 0,
      notes: ["损坏副本连 JSON 都不是，无法自动抢救"],
    };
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
