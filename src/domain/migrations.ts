/**
 * 存档迁移。
 *
 * 这是「以后加新功能时数据还在不在」的结构性保证。
 *
 * ── 加功能时必须遵守的规则 ──────────────────────────────────────────────
 * 1. **永远不要改 STORAGE_KEY 和 SAVE_APP_ID。** 改了就等于换库。
 * 2. **新增字段一律按可选处理**，不要让旧记录因为缺字段而校验失败。
 * 3. **改了记录结构或经验规则时，必须做两件事**：
 *      a. 把 SAVE_VERSION 加一；
 *      b. 在下面 MIGRATIONS 里补一个「旧版本 → 新版本」的迁移函数。
 *    这样老存档（包括你存在 iCloud 里的导出文件）会被自动升级，而不是被判为非法。
 * 4. 迁移函数必须是纯函数、可重复执行、只增不删，绝不抛错（返回原样即可）。
 * ────────────────────────────────────────────────────────────────────────
 */

import { SAVE_VERSION } from '../config/variant';

/** 把版本 n 的存档升级到版本 n+1 */
export type SaveMigration = (save: Record<string, unknown>) => Record<string, unknown>;

/**
 * 迁移表：键是「起始版本号」。
 *
 * v1 → v2：新增体修动作（引体向上 / 俯卧撑 / 卷腹 / 俄罗斯转体）。
 * 记录的字段没有变化，只是 type 多了四种取值，所以这一步不需要改任何数据，
 * 但仍然保留一条显式规则：以后再加结构变化时，必须顺着这条链继续往下写。
 */
export const MIGRATIONS: Record<number, SaveMigration> = {
  1: (save) => save,
};

export interface MigrationOutcome {
  /** 升级后的存档对象 */
  save: Record<string, unknown>;
  /** 依次执行过的迁移起点版本，例如 [1, 2] */
  applied: number[];
}

export type MigrationResult = { ok: true; value: MigrationOutcome } | { ok: false; error: string };

/**
 * 把存档逐级升级到 targetVersion。
 * - 版本低于当前 → 依次执行迁移
 * - 版本等于当前 → 原样返回
 * - 版本高于当前 → 明确拒绝（说明用户在用一个旧版应用打开新版存档）
 */
export function migrateSave(raw: Record<string, unknown>, targetVersion = SAVE_VERSION): MigrationResult {
  const rawVersion = raw.version;

  if (typeof rawVersion !== 'number' || !Number.isInteger(rawVersion) || rawVersion < 1) {
    return { ok: false, error: `存档缺少合法的版本号（version），实际为 ${JSON.stringify(rawVersion)}` };
  }

  if (rawVersion > targetVersion) {
    return {
      ok: false,
      error: `这份存档来自更新的版本（v${rawVersion}），当前应用只支持到 v${targetVersion}。请先更新应用再导入，不要降级使用。`,
    };
  }

  let current = { ...raw };
  let version = rawVersion;
  const applied: number[] = [];

  while (version < targetVersion) {
    const migration = MIGRATIONS[version];
    if (!migration) {
      return {
        ok: false,
        error: `缺少 v${version} → v${version + 1} 的迁移规则，无法安全升级这份存档`,
      };
    }
    let next: Record<string, unknown>;
    try {
      next = migration(current);
    } catch (err) {
      return { ok: false, error: `执行 v${version} → v${version + 1} 迁移时出错：${(err as Error).message}` };
    }
    if (next === null || typeof next !== 'object') {
      return { ok: false, error: `迁移 v${version} → v${version + 1} 返回了非法结果` };
    }
    current = { ...next, version: version + 1 };
    applied.push(version);
    version += 1;
  }

  return { ok: true, value: { save: current, applied } };
}
