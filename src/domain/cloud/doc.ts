import {
  mergeStudySettings,
  normalizeStudySettings,
  type StudySettings,
} from "../studySettings";
import { stripRetiredRecordFields } from "../retiredData";
/**
 * 云端文档结构 + 合并算法。
 *
 * 云端的「单位」不是一条条 Record，而是整份文档 `CloudDoc`。
 * 这样做的好处：合并、冲突、离线补齐都只需要处理一个纯函数 mergeDocs。
 *
 * 合并规则（决定性、可交换，两端算出的结果一致）：
 *  1. 记录是**只增不改**的事件，所以基本操作是「按 id 求并集」。
 *  2. 清空 / 导入 / 恢复快照属于「整份替换」，会让 epoch +1 并记下 epochAt。
 *     epoch 大的一方是基底；另一方只在 epochAt 之后新增的记录才被保留，
 *     这样既不会把旧数据带回来，也不会丢掉另一台设备刚记的新进度。
 *  3. 换代边界严格按 epochAt 比较：清空之后记的（timestamp > epochAt）才会保留。
 *     不做「宽容期」——否则刚清空完，2 分钟内记的记录会被另一台设备重新带回来，
 *     看起来就像「清空失败」。设备时间由系统校准，误差远小于一次同步间隔。
 */

import {
  MAX_RECORD_WORDS,
  expFor,
  focusFields,
  isActionType,
  type ActionType,
  type TrainRecord,
} from "../records";

export const CLOUD_SCHEMA = 1;
export const MAX_CLOUD_RECORDS = 200_000;
export interface CloudDoc {
  schema: number;
  /** 整份替换的代数，只在清空 / 导入 / 恢复快照时 +1 */
  epoch: number;
  /** 该代开始的时刻（毫秒） */
  epochAt: number;
  /** 最后修改时刻（毫秒，客户端时钟，仅用于展示） */
  updatedAt: number;
  /** 最后修改设备 id */
  device: string;
  records: TrainRecord[];
  settings?: StudySettings;
}

export interface DocSource {
  settings?: StudySettings;
  epoch: number;
  epochAt: number;
  device: string;
}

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
 * 校验并规整来自云端的记录。
 * **经验一律按单词数重算**，不采信云端写死的 exp ——
 * 即使有人拿着恢复密钥改了密文，也无法凭空造出经验。
 */
export function normalizeRecords(raw: unknown): {
  records: TrainRecord[];
  dropped: number;
} {
  if (!Array.isArray(raw)) return { records: [], dropped: 0 };
  const records: TrainRecord[] = [];
  const seen = new Set<string>();
  let dropped = 0;

  for (const item of raw.slice(0, MAX_CLOUD_RECORDS)) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      dropped += 1;
      continue;
    }
    const r = item as Record<string, unknown>;
    const type = r.type;
    const focus = focusFields(r);
    const zeroFocus =
      type === "custom" &&
      r.focusCompleted === false &&
      typeof r.focusSeconds === "number" &&
      r.focusSeconds > 0 &&
      r.words === 0 &&
      r.exp === 0 &&
      r.expPerWord === 1 &&
      r.unit === "点";
    if (
      typeof r.id !== "string" ||
      r.id.length === 0 ||
      r.id.length > 128 ||
      seen.has(r.id) ||
      !isActionType(type) ||
      typeof r.date !== "string" ||
      !isValidDateKey(r.date) ||
      typeof r.timestamp !== "number" ||
      !Number.isFinite(r.timestamp) ||
      r.timestamp <= 0 ||
      typeof r.words !== "number" ||
      !Number.isInteger(r.words) ||
      (r.words <= 0 && !zeroFocus) ||
      r.words > MAX_RECORD_WORDS
    ) {
      dropped += 1;
      continue;
    }
    if (!focus.ok) {
      dropped++;
      continue;
    }
    if (
      type === "custom" &&
      (typeof r.label !== "string" ||
        !r.label.trim() ||
        r.label.length > 24 ||
        !Number.isInteger(r.expPerWord) ||
        (r.expPerWord as number) <= 0 ||
        (r.expPerWord as number) > MAX_RECORD_WORDS)
    ) {
      dropped++;
      continue;
    }
    seen.add(r.id);
    records.push({
      ...focus.fields,
      ...(type === "custom"
        ? {
            label: (r.label as string).trim(),
            expPerWord: r.expPerWord as number,
            unit: typeof r.unit === "string" ? r.unit.slice(0, 4) : "次",
          }
        : {}),
      id: r.id,
      date: r.date,
      timestamp: r.timestamp,
      type: type as ActionType,
      words: r.words,
      exp:
        type === "custom"
          ? r.words * (r.expPerWord as number)
          : expFor(type as ActionType, r.words),
    });
  }

  records.sort(
    (a, b) =>
      a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return { records, dropped };
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** 把任意来源的对象规整成 CloudDoc；坏字段按保守值处理，绝不抛错 */
export function normalizeDoc(
  raw: unknown,
  device = "unknown",
): { doc: CloudDoc; dropped: number } {
  const obj =
    raw !== null && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const { records, dropped } = normalizeRecords(obj.records);
  const deviceId =
    typeof obj.device === "string" &&
    obj.device.length > 0 &&
    obj.device.length <= 64
      ? obj.device
      : device;
  return {
    doc: {
      schema: CLOUD_SCHEMA,
      epoch: Math.max(0, Math.floor(num(obj.epoch))),
      epochAt: Math.max(0, Math.floor(num(obj.epochAt))),
      updatedAt: Math.max(0, Math.floor(num(obj.updatedAt))),
      device: deviceId,
      records,
      ...(obj.settings && typeof obj.settings === "object"
        ? { settings: normalizeStudySettings(obj.settings) }
        : {}),
    },
    dropped,
  };
}

function dedupeById(records: readonly TrainRecord[]): TrainRecord[] {
  const map = new Map<string, TrainRecord>();
  for (const r of records) {
    const old = map.get(r.id);
    if (!old) map.set(r.id, r);
  }
  return [...map.values()];
}

/** 合并两份云端文档（纯函数，不读时间、不读存储） */
export function mergeDocs(a: CloudDoc, b: CloudDoc): CloudDoc {
  const sameEpoch = a.epoch === b.epoch;

  let base: CloudDoc;
  let other: CloudDoc;
  if (sameEpoch) {
    base = a.epochAt >= b.epochAt ? a : b;
    other = base === a ? b : a;
  } else {
    base = a.epoch > b.epoch ? a : b;
    other = base === a ? b : a;
  }

  // 同一代：两边都是有效记录，直接并集
  // 换代：只保留另一台设备在换代之后新记的部分
  const cutoff = sameEpoch ? 0 : base.epochAt;
  const kept = sameEpoch
    ? other.records
    : other.records.filter((r) => (r.endedAt ?? r.timestamp) > cutoff);

  const records = dedupeById([...base.records, ...kept]).sort(
    (x, y) =>
      x.timestamp - y.timestamp || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0),
  );

  let settings =
    base.settings || other.settings
      ? mergeStudySettings(base.settings, other.settings)
      : undefined;
  if (!sameEpoch && base.settings && other.settings) {
    // 整份恢复采用该代的设置；只接纳另一设备在换代后真正新改的字段。
    settings = mergeStudySettings(base.settings, {
      ...base.settings,
      categories: other.settings.categories.filter((c) => c.updatedAt > cutoff),
      agreements: other.settings.agreements?.filter((plan) => plan.updatedAt > cutoff),
      dailyPlans: other.settings.dailyPlans?.filter((plan) => plan.updatedAt > cutoff),
      dailyGoal:
        other.settings.dailyGoal.updatedAt > cutoff
          ? other.settings.dailyGoal
          : base.settings.dailyGoal,
      plan:
        other.settings.planUpdatedAt > cutoff
          ? other.settings.plan
          : base.settings.plan,
      planUpdatedAt:
        other.settings.planUpdatedAt > cutoff
          ? other.settings.planUpdatedAt
          : base.settings.planUpdatedAt,
    });
  }
  return {
    schema: CLOUD_SCHEMA,
    epoch: base.epoch,
    epochAt: Math.max(a.epochAt, b.epochAt),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    device: base.device,
    ...(settings ? { settings } : {}),
    records: records.slice(-MAX_CLOUD_RECORDS),
  };
}

/**
 * 不看到 epoch、直接求并集。
 * 只用于「首次连接一台已经有本地记录的新设备」：宁可多留，也不要在绑定的一瞬间吞掉记录。
 */
export function mergeAll(a: CloudDoc, b: CloudDoc): CloudDoc {
  const records = dedupeById([...a.records, ...b.records]).sort(
    (x, y) =>
      x.timestamp - y.timestamp || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0),
  );
  return {
    schema: CLOUD_SCHEMA,
    epoch: Math.max(a.epoch, b.epoch),
    epochAt: Math.max(a.epochAt, b.epochAt),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    device: a.device,
    ...(a.settings || b.settings
      ? { settings: mergeStudySettings(a.settings, b.settings) }
      : {}),
    records: records.slice(-MAX_CLOUD_RECORDS),
  };
}

export function docFromRecords(
  records: readonly TrainRecord[],
  source: DocSource,
  now = Date.now(),
): CloudDoc {
  return {
    schema: CLOUD_SCHEMA,
    epoch: Math.max(0, Math.floor(source.epoch)),
    epochAt: Math.max(0, Math.floor(source.epochAt)),
    updatedAt: now,
    device: source.device,
    ...(source.settings
      ? { settings: normalizeStudySettings(source.settings) }
      : {}),
    records: records
      .map(stripRetiredRecordFields)
      .sort(
        (x, y) =>
          x.timestamp - y.timestamp || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0),
      ),
  };
}

export function emptyDoc(device: string, now = Date.now()): CloudDoc {
  return {
    schema: CLOUD_SCHEMA,
    epoch: 1,
    epochAt: now,
    updatedAt: now,
    device,
    records: [],
  };
}

/** 两份记录的 id 集合是否完全一致（用于判断「这次拉取有没有带来新东西」） */
export function sameRecordIds(
  a: readonly TrainRecord[],
  b: readonly TrainRecord[],
): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a.map((r) => r.id));
  for (const r of b) if (!set.has(r.id)) return false;
  return true;
}

export function sameRecords(
  a: readonly TrainRecord[],
  b: readonly TrainRecord[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.timestamp !== y.timestamp ||
      x.words !== y.words ||
      x.exp !== y.exp ||
      x.type !== y.type ||
      x.date !== y.date ||
      x.label !== y.label ||
      x.unit !== y.unit ||
      x.expPerWord !== y.expPerWord ||
      x.focusSeconds !== y.focusSeconds ||
      x.focusCompleted !== y.focusCompleted ||
      x.categoryId !== y.categoryId ||
      x.sessionId !== y.sessionId ||
      x.endedAt !== y.endedAt ||
      x.testOnly !== y.testOnly ||
      JSON.stringify(x.focusSegments) !== JSON.stringify(y.focusSegments)
    ) {
      return false;
    }
  }
  return true;
}
