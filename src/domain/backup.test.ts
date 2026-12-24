import { describe, expect, it } from 'vitest';
import { MAX_SNAPSHOTS } from '../config/variant';
import { expFor, type ActionType, type TrainRecord } from './records';
import { sumExp } from './stats';
import {
  backupStatus,
  clearSnapshots,
  createSnapshot,
  getSnapshot,
  isBackupReminderSnoozed,
  listSnapshots,
  markExported,
  maybeAutoSnapshot,
  snoozeBackupReminder,
} from './backup';

/** 内存版 Storage，避免测试依赖浏览器环境 */
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

let seq = 0;
function rec(type: ActionType, date: string): TrainRecord {
  seq += 1;
  const ts = Date.parse(`${date}T09:00:00`) + seq * 2000;
  return {
    id: `r-${seq}`,
    date,
    timestamp: ts,
    type,
    words: 10,
    exp: expFor(type, 10),
  };
}

const recordsOf = (n: number, date = '2026-03-15'): TrainRecord[] =>
  Array.from({ length: n }, () => rec('learn', date));

const at = (iso: string) => Date.parse(iso);

describe('快照生成与读取', () => {
  it('空记录不产生快照', () => {
    const store = new MemoryStorage();
    expect(createSnapshot([], 'manual', at('2026-03-15T10:00:00'), store)).toBeNull();
    expect(listSnapshots(store)).toHaveLength(0);
  });

  it('快照记录经验与条数，且能按 id 取回', () => {
    const store = new MemoryStorage();
    const records = recordsOf(3);
    const snap = createSnapshot(records, 'manual', at('2026-03-15T10:00:00'), store)!;
    expect(snap.count).toBe(3);
    expect(snap.exp).toBe(300);

    const found = getSnapshot(snap.id, store)!;
    expect(found.records).toHaveLength(3);
    expect(sumExp(found.records)).toBe(300);
  });

  it('列表按时间倒序，最新的在最前', () => {
    const store = new MemoryStorage();
    createSnapshot(recordsOf(1), 'manual', at('2026-03-13T10:00:00'), store);
    createSnapshot(recordsOf(2), 'manual', at('2026-03-15T10:00:00'), store);
    createSnapshot(recordsOf(3), 'manual', at('2026-03-14T10:00:00'), store);

    const list = listSnapshots(store);
    expect(list.map((s) => s.count)).toEqual([2, 3, 1]);
  });

  it('快照数量有上限，超出后丢弃最旧的', () => {
    const store = new MemoryStorage();
    for (let i = 0; i < MAX_SNAPSHOTS + 5; i += 1) {
      createSnapshot(recordsOf(i + 1), 'manual', at('2026-03-01T10:00:00') + i * 2000, store);
    }
    const list = listSnapshots(store);
    expect(list).toHaveLength(MAX_SNAPSHOTS);
    // 最新的那份一定还在
    expect(list[0]!.count).toBe(MAX_SNAPSHOTS + 5);
  });

  it('数据损坏时返回空列表而不是抛错', () => {
    const store = new MemoryStorage();
    store.setItem('realm-vocab-trainer/v1/snapshots', '{不是 JSON');
    expect(listSnapshots(store)).toEqual([]);

    store.setItem('realm-vocab-trainer/v1/snapshots', JSON.stringify([{ id: 1 }, null, 'x']));
    expect(listSnapshots(store)).toEqual([]);
  });

  it('可以清空快照', () => {
    const store = new MemoryStorage();
    createSnapshot(recordsOf(2), 'manual', at('2026-03-15T10:00:00'), store);
    clearSnapshots(store);
    expect(listSnapshots(store)).toHaveLength(0);
  });
});

describe('自动快照策略', () => {
  it('第一次有记录时建立当日快照', () => {
    const store = new MemoryStorage();
    const snap = maybeAutoSnapshot(recordsOf(5), at('2026-03-15T10:00:00'), store);
    expect(snap?.reason).toBe('daily');
    expect(listSnapshots(store)).toHaveLength(1);
  });

  it('同一天内记录小幅增长不会重复建快照', () => {
    const store = new MemoryStorage();
    maybeAutoSnapshot(recordsOf(5), at('2026-03-15T10:00:00'), store);
    expect(maybeAutoSnapshot(recordsOf(9), at('2026-03-15T20:00:00'), store)).toBeNull();
    expect(listSnapshots(store)).toHaveLength(1);
  });

  it('跨自然日会再建一份', () => {
    const store = new MemoryStorage();
    maybeAutoSnapshot(recordsOf(5), at('2026-03-15T10:00:00'), store);
    const snap = maybeAutoSnapshot(recordsOf(12), at('2026-03-16T08:00:00'), store);
    expect(snap?.reason).toBe('daily');
    expect(listSnapshots(store)).toHaveLength(2);
  });

  it('同一天内记录涨了 50 条以上会补一份', () => {
    const store = new MemoryStorage();
    maybeAutoSnapshot(recordsOf(10), at('2026-03-15T10:00:00'), store);
    expect(maybeAutoSnapshot(recordsOf(40), at('2026-03-15T12:00:00'), store)).toBeNull();
    const snap = maybeAutoSnapshot(recordsOf(61), at('2026-03-15T18:00:00'), store);
    expect(snap?.reason).toBe('growth');
    expect(listSnapshots(store)).toHaveLength(2);
  });

  it('恢复某份快照能回到当时的进度', () => {
    const store = new MemoryStorage();
    const before = maybeAutoSnapshot(recordsOf(10), at('2026-03-15T10:00:00'), store)!;
    const after = recordsOf(60);

    expect(sumExp(after)).toBe(6000);
    const restored = getSnapshot(before.id, store)!;
    expect(sumExp(restored.records)).toBe(1000);
    expect(restored.records).toHaveLength(10);
  });
});

describe('备份提醒', () => {
  const records = recordsOf(10);

  it('记录太少时不打扰', () => {
    const store = new MemoryStorage();
    expect(backupStatus(recordsOf(3), at('2026-03-15T10:00:00'), store).shouldRemind).toBe(false);
  });

  it('从未备份过时会提醒', () => {
    const store = new MemoryStorage();
    const status = backupStatus(records, at('2026-03-15T10:00:00'), store);
    expect(status.shouldRemind).toBe(true);
    expect(status.daysSinceExport).toBeNull();
  });

  it('没有记录时不打扰', () => {
    const store = new MemoryStorage();
    expect(backupStatus([], at('2026-03-15T10:00:00'), store).shouldRemind).toBe(false);
  });

  it('刚备份过不提醒，超过 7 天再提醒', () => {
    const store = new MemoryStorage();
    markExported(at('2026-03-15T10:00:00'), store);
    expect(backupStatus(records, at('2026-03-18T10:00:00'), store).shouldRemind).toBe(false);

    const later = backupStatus(records, at('2026-03-25T10:00:00'), store);
    expect(later.shouldRemind).toBe(true);
    expect(later.daysSinceExport).toBe(10);
  });

  it('选择「今天不再提醒」后当天静默，第二天恢复', () => {
    const store = new MemoryStorage();
    markExported(at('2026-03-01T10:00:00'), store);
    snoozeBackupReminder('2026-03-15', store);

    expect(isBackupReminderSnoozed('2026-03-15', store)).toBe(true);
    expect(backupStatus(records, at('2026-03-15T20:00:00'), store).shouldRemind).toBe(false);
    expect(backupStatus(records, at('2026-03-16T09:00:00'), store).shouldRemind).toBe(true);
  });
});
