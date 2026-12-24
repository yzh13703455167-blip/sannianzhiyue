import { describe, expect, it, vi } from 'vitest';
import { SAVE_VERSION } from '../config/variant';
import { MIGRATIONS, migrateSave } from './migrations';

describe('存档迁移', () => {
  it('当前版本的存档原样通过，不执行任何迁移', () => {
    const result = migrateSave({ version: SAVE_VERSION, records: [] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.applied).toEqual([]);
    expect(result.value.save.version).toBe(SAVE_VERSION);
  });

  it('缺少或非法版本号时明确报错', () => {
    for (const bad of [undefined, null, '1', 0, -1, 1.5]) {
      const result = migrateSave({ version: bad, records: [] });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error).toContain('版本号');
    }
  });

  it('存档版本高于应用时拒绝，并提示不要降级', () => {
    const result = migrateSave({ version: SAVE_VERSION + 3, records: [] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('更新的版本');
  });

  it('缺少迁移规则时不会静默放过', () => {
    const result = migrateSave({ version: SAVE_VERSION, records: [] }, SAVE_VERSION + 2);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('迁移规则');
  });

  it('注册了迁移规则时能逐级升级', () => {
    const spy = vi.fn((save: Record<string, unknown>) => ({
      ...save,
      records: (save.records as unknown[]).map((r) => ({ ...(r as object), tag: 'upgraded' })),
    }));
    MIGRATIONS[SAVE_VERSION] = spy;
    MIGRATIONS[SAVE_VERSION + 1] = (save) => save;

    try {
      const result = migrateSave({ version: SAVE_VERSION, records: [{ id: 'x' }] }, SAVE_VERSION + 2);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.applied).toEqual([SAVE_VERSION, SAVE_VERSION + 1]);
      expect(result.value.save.version).toBe(SAVE_VERSION + 2);
      expect((result.value.save.records as Array<{ tag?: string }>)[0]!.tag).toBe('upgraded');
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      delete MIGRATIONS[SAVE_VERSION];
      delete MIGRATIONS[SAVE_VERSION + 1];
    }
  });

  it('迁移函数抛错时返回可读错误而不是崩溃', () => {
    MIGRATIONS[SAVE_VERSION] = () => {
      throw new Error('故意炸一下');
    };
    try {
      const result = migrateSave({ version: SAVE_VERSION, records: [] }, SAVE_VERSION + 1);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error).toContain('故意炸一下');
    } finally {
      delete MIGRATIONS[SAVE_VERSION];
    }
  });

  it('迁移函数返回非法结果时拒绝', () => {
    MIGRATIONS[SAVE_VERSION] = () => null as unknown as Record<string, unknown>;
    try {
      const result = migrateSave({ version: SAVE_VERSION, records: [] }, SAVE_VERSION + 1);
      expect(result.ok).toBe(false);
    } finally {
      delete MIGRATIONS[SAVE_VERSION];
    }
  });

  it('迁移不会修改传入的原对象', () => {
    const original = { version: SAVE_VERSION, records: [{ id: 'x' }] };
    migrateSave(original);
    expect(original.version).toBe(SAVE_VERSION);
  });
});
