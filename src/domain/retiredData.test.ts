import { expect, it } from 'vitest';
import { removeRetiredData } from './retiredData';
it('清理两版退休 key，保留学习、履历、快照与账号', () => {
  const map = new Map<string, string>();
  for (const base of ['realm-vocab-trainer/v1', 'realm-vocab-trainer/test-v1']) {
    for (const suffix of ['', '/snapshots', '/cloud-config', '/custom', '/quests', '/inventory', '/shop', '/combat-loadout']) map.set(base + suffix, 'unchanged');
  }
  const storage = { removeItem: (key: string) => { map.delete(key); } } as Storage;
  removeRetiredData(storage); removeRetiredData(storage);
  expect(map.size).toBe(10);
  expect([...map.values()].every(v => v === 'unchanged')).toBe(true);
  expect([...map.keys()].some(k => /inventory|shop|combat-loadout/.test(k))).toBe(false);
});
it('存储拒绝访问也不影响启动', () => {
  expect(() => removeRetiredData({ removeItem: () => { throw Error('denied'); } } as unknown as Storage)).not.toThrow();
});
