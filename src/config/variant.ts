/**
 * 应用变体配置。
 *
 * 同一套源码通过 Vite mode 产出两份互不干扰的应用：
 *   npm run dev / build           → 正式版（本体）
 *   npm run dev:test / build:test → 测试版（快速升级，用于验收检查）
 *
 * 两份应用使用不同的 localStorage key 与不同的存档标识，
 * 因此即使部署在同一个域名下，进度也不会互相污染，存档也无法互相导入。
 */

export type AppVariant = 'main' | 'test';

export const APP_VARIANT: AppVariant = import.meta.env.VITE_APP_VARIANT === 'test' ? 'test' : 'main';

/** 是否为测试版 */
export const IS_TEST = APP_VARIANT === 'test';

/** 本地存档 key —— 两份应用完全不同 */
export const STORAGE_KEY = IS_TEST ? 'realm-vocab-trainer/test-v1' : 'realm-vocab-trainer/v1';

/** 测试版按钮批次偏好的存储 key */
export const BATCH_STORAGE_KEY = 'realm-vocab-trainer/test-batches';

/** 当前修炼板块（英语 / 体修）的存储 key */
export const BOARD_STORAGE_KEY = `${STORAGE_KEY}/board`;

/** 存档文件标识 —— 两份应用的存档互不接受 */
export const SAVE_APP_ID = IS_TEST ? 'realm-vocab-trainer-test' : 'realm-vocab-trainer';

/**
 * 存档结构版本。
 * v2：新增体修动作（pullup / pushup / crunch / twist）。
 *    记录字段没变，只是 type 多取值；v1 存档会由 migrations.ts 自动升级。
 */
export const SAVE_VERSION = 2;

/** 本地存档损坏时的备份 key */
export const CORRUPT_BACKUP_KEY = `${STORAGE_KEY}/corrupt-backup`;

/** 自动快照的存储 key */
export const SNAPSHOT_STORAGE_KEY = `${STORAGE_KEY}/snapshots`;

/** 上次导出备份时间的存储 key */
export const LAST_EXPORT_KEY = `${STORAGE_KEY}/last-export`;

/** 用户选择「今天不再提醒备份」的日期 key */
export const BACKUP_SNOOZE_KEY = `${STORAGE_KEY}/backup-snooze`;

/** 自动快照最多保留几份 */
export const MAX_SNAPSHOTS = 14;
/** 快照总体积上限（字节），超出后丢弃最旧的 */
export const MAX_SNAPSHOT_BYTES = 2_500_000;
/** 记录条数比上次快照多出这么多条时，补一份新快照 */
export const SNAPSHOT_RECORD_STEP = 50;
/** 多少天没有导出备份就提醒 */
export const BACKUP_REMIND_DAYS = 7;

export const APP_TITLE = IS_TEST ? '三年之约 · 测试版' : '三年之约';
export const APP_SHORT_TITLE = IS_TEST ? '三年之约测试' : '三年之约';

/** 测试版可选的「一次点击记 N 次」批次 */
export const BATCH_OPTIONS = [1, 5, 10, 50];
export const DEFAULT_BATCH = 10;
