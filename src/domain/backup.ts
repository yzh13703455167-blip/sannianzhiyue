import {
  loadStudySettings,
  normalizeStudySettings,
  type StudySettings,
} from "./studySettings";
import { stripRetiredRecordFields } from "./retiredData";
import { isActionType } from "./records";
/**
 * 数据安全网：自动本地快照 + 备份提醒。
 *
 * 目标：让「误操作 / 导入坏档 / 换设备」都能救回来。
 *  - 快照完全自动生成，用户无法编辑其中的经验值，因此不会变成修改进度的后门；
 *  - 快照与正式存档存在同一个 localStorage 里，容量有上限，超出后丢弃最旧的；
 *  - 真正的异地备份交给「一键存到 iCloud 云盘」（导出页调用系统分享面板）。
 */

import {
  LAST_EXPORT_KEY,
  MAX_SNAPSHOT_BYTES,
  MAX_SNAPSHOTS,
  BACKUP_SNOOZE_KEY,
  SNAPSHOT_RECORD_STEP,
  SNAPSHOT_STORAGE_KEY,
} from "../config/variant";
import { localDateKey, type TrainRecord } from "./records";
import { sumExp } from "./stats";

export interface Snapshot {
  id: string;
  /** 生成时刻 */
  at: number;
  /** 生成原因 */
  reason: SnapshotReason;
  /** 记录条数 */
  count: number;
  /** 累计经验（冗余存一份便于列表展示，恢复时以 records 为准重新计算） */
  exp: number;
  records: TrainRecord[];
  settings?: StudySettings;
}

export type SnapshotReason =
  | "daily"
  | "growth"
  | "before-import"
  | "before-reset"
  | "before-restore"
  | "manual";

export const SNAPSHOT_REASON_LABEL: Record<SnapshotReason, string> = {
  daily: "每日自动",
  growth: "自动（记录增长）",
  "before-import": "导入前",
  "before-reset": "清空前",
  "before-restore": "恢复前",
  manual: "手动",
};

function safeStorage(storage?: Storage): Storage | undefined {
  if (storage) return storage;
  try {
    if (typeof window === "undefined" || !window.localStorage) return undefined;
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is TrainRecord {
  if (value === null || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    typeof r.date === "string" &&
    typeof r.timestamp === "number" &&
    isActionType(r.type) &&
    typeof r.words === "number" &&
    typeof r.exp === "number"
  );
}

/** 读取全部快照，最新的在前；数据损坏时返回空数组而不是抛错 */
export function listSnapshots(storage?: Storage): Snapshot[] {
  const store = safeStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (s): s is Snapshot =>
          s !== null &&
          typeof s === "object" &&
          typeof s.id === "string" &&
          typeof s.at === "number" &&
          Array.isArray(s.records) &&
          s.records.every(isRecord),
      )
      .map((s) => ({
        ...s,
        records: s.records.map(stripRetiredRecordFields),
        ...(s.settings ? { settings: normalizeStudySettings(s.settings) } : {}),
      }))
      .sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

function persist(snapshots: Snapshot[], storage?: Storage): boolean {
  const store = safeStorage(storage);
  if (!store) return false;

  // 先按条数裁剪，再按体积裁剪，永远保留最新的
  let kept = [...snapshots].sort((a, b) => b.at - a.at).slice(0, MAX_SNAPSHOTS);
  let serialized = JSON.stringify(kept);
  while (serialized.length > MAX_SNAPSHOT_BYTES && kept.length > 1) {
    kept = kept.slice(0, -1);
    serialized = JSON.stringify(kept);
  }

  try {
    store.setItem(SNAPSHOT_STORAGE_KEY, serialized);
    return true;
  } catch {
    // 配额不足：退一步只保留最新 3 份再试一次
    try {
      store.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(kept.slice(0, 3)));
      return true;
    } catch {
      return false;
    }
  }
}

function nextId(at: number, count: number): string {
  return `snap-${at.toString(36)}-${count}`;
}

/** 生成一份快照（不做去重判断） */
export function createSnapshot(
  records: readonly TrainRecord[],
  reason: SnapshotReason,
  at: number = Date.now(),
  storage?: Storage,
): Snapshot | null {
  if (records.length === 0) return null;
  const snapshot: Snapshot = {
    id: nextId(at, records.length),
    at,
    reason,
    count: records.length,
    exp: sumExp(records),
    settings: loadStudySettings(storage),
    records: [...records].sort((a, b) => a.timestamp - b.timestamp),
  };
  const ok = persist([snapshot, ...listSnapshots(storage)], storage);
  return ok ? snapshot : null;
}

/**
 * 按需自动快照：
 *  - 今天还没有快照 → 建一份（相当于记录下「今天开始前」的状态）
 *  - 记录条数比最新快照多出 SNAPSHOT_RECORD_STEP 条 → 建一份
 */
export function maybeAutoSnapshot(
  records: readonly TrainRecord[],
  at: number = Date.now(),
  storage?: Storage,
): Snapshot | null {
  if (records.length === 0) return null;
  const existing = listSnapshots(storage);
  const newest = existing[0];

  if (!newest) return createSnapshot(records, "daily", at, storage);

  const sameDay = localDateKey(newest.at) === localDateKey(at);
  if (!sameDay) return createSnapshot(records, "daily", at, storage);

  if (records.length - newest.count >= SNAPSHOT_RECORD_STEP) {
    return createSnapshot(records, "growth", at, storage);
  }
  return null;
}

export function getSnapshot(
  id: string,
  storage?: Storage,
): Snapshot | undefined {
  return listSnapshots(storage).find((s) => s.id === id);
}

export function clearSnapshots(storage?: Storage): void {
  const store = safeStorage(storage);
  try {
    store?.removeItem(SNAPSHOT_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

// ─────────────────────────── 备份（导出）提醒 ───────────────────────────

export function getLastExportedAt(storage?: Storage): number | null {
  const store = safeStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(LAST_EXPORT_KEY);
    const value = raw ? Number(raw) : Number.NaN;
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function markExported(at: number = Date.now(), storage?: Storage): void {
  const store = safeStorage(storage);
  try {
    store?.setItem(LAST_EXPORT_KEY, String(at));
  } catch {
    /* ignore */
  }
}

export function snoozeBackupReminder(
  day: string = localDateKey(),
  storage?: Storage,
): void {
  const store = safeStorage(storage);
  try {
    store?.setItem(BACKUP_SNOOZE_KEY, day);
  } catch {
    /* ignore */
  }
}

export function isBackupReminderSnoozed(
  day: string = localDateKey(),
  storage?: Storage,
): boolean {
  const store = safeStorage(storage);
  try {
    return store?.getItem(BACKUP_SNOOZE_KEY) === day;
  } catch {
    return false;
  }
}

/** 记录条数少于这个数就不提醒备份，免得刚开始用就被打扰 */
export const MIN_RECORDS_TO_REMIND = 10;

export interface BackupStatus {
  /** 是否需要提醒备份 */
  shouldRemind: boolean;
  /** 距上次备份的天数；从未备份过为 null */
  daysSinceExport: number | null;
  lastExportedAt: number | null;
}

export function backupStatus(
  records: readonly TrainRecord[],
  now: number = Date.now(),
  storage?: Storage,
  remindDays = 7,
): BackupStatus {
  const lastExportedAt = getLastExportedAt(storage);
  // 只有攒够一定记录才值得提醒，避免刚点一下就弹出来烦人
  if (records.length < MIN_RECORDS_TO_REMIND) {
    return { shouldRemind: false, daysSinceExport: null, lastExportedAt };
  }
  if (lastExportedAt === null) {
    return {
      shouldRemind: !isBackupReminderSnoozed(localDateKey(now), storage),
      daysSinceExport: null,
      lastExportedAt: null,
    };
  }
  const days = Math.floor((now - lastExportedAt) / 86_400_000);
  return {
    shouldRemind:
      days >= remindDays &&
      !isBackupReminderSnoozed(localDateKey(now), storage),
    daysSinceExport: days,
    lastExportedAt,
  };
}
