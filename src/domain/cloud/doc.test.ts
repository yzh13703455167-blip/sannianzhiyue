import { describe, expect, it } from 'vitest';
import type { TrainRecord } from '../records';
import {
  docFromRecords,
  mergeAll,
  mergeDocs,
  normalizeDoc,
  normalizeRecords,
  sameRecordIds,
  sameRecords,
  type CloudDoc,
} from './doc';

const BASE = 1_700_000_000_000;

function rec(id: string, ts: number, type: 'learn' | 'review' = 'learn', words = 10): TrainRecord {
  return {
    id,
    date: '2026-10-18',
    timestamp: ts,
    type,
    words,
    exp: words * (type === 'learn' ? 10 : 3),
  };
}

function doc(records: TrainRecord[], epoch = 1, epochAt = BASE): CloudDoc {
  return { schema: 1, epoch, epochAt, updatedAt: BASE, device: 'dev-a', records };
}

describe('normalizeRecords', () => {
  it('体修记录也能通过云端校验，经验按次数重算', () => {
    const { records, dropped } = normalizeRecords([
      { id: 'b1', date: '2026-10-19', timestamp: BASE, type: 'pullup', words: 8, exp: 999 },
      { id: 'b2', date: '2026-10-19', timestamp: BASE + 1, type: 'twist', words: 25, exp: 50 },
    ]);
    expect(dropped).toBe(0);
    expect(records.map((r) => r.exp)).toEqual([40, 50]);
  });

  it('按单词数重算经验，不采信云端写的 exp', () => {
    const { records } = normalizeRecords([{ ...rec('a', BASE), exp: 999_999 }]);
    expect(records).toHaveLength(1);
    expect(records[0].exp).toBe(100);
  });

  it('丢掉不合法记录并计数', () => {
    const { records, dropped } = normalizeRecords([
      rec('ok', BASE),
      { ...rec('bad-words', BASE), words: 0 },
      { ...rec('bad-type', BASE), type: 'hack' },
      { ...rec('bad-date', BASE), date: '2026-02-30' },
      { ...rec('bad-ts', BASE), timestamp: 0 },
      { id: 'x' },
      null,
    ]);
    expect(records.map((r) => r.id)).toEqual(['ok']);
    expect(dropped).toBe(6);
  });

  it('重复 id 只留第一条', () => {
    const { records, dropped } = normalizeRecords([rec('dup', BASE), rec('dup', BASE + 1)]);
    expect(records).toHaveLength(1);
    expect(dropped).toBe(1);
  });

  it('不是数组时返回空', () => {
    expect(normalizeRecords({}).records).toEqual([]);
  });
});

describe('mergeDocs', () => {
  it('同一代：按 id 求并集', () => {
    const merged = mergeDocs(doc([rec('a', BASE + 1)]), doc([rec('b', BASE + 2)]));
    expect(merged.records.map((r) => r.id)).toEqual(['a', 'b']);
    expect(merged.epoch).toBe(1);
  });

  it('同一 id 不会重复', () => {
    const merged = mergeDocs(doc([rec('a', BASE)]), doc([rec('a', BASE)]));
    expect(merged.records).toHaveLength(1);
  });

  it('换代后：赢家为基底，输家只有换代之后的新记录能留下', () => {
    const old = doc([rec('old', BASE - 500_000), rec('pre', BASE - 300_000)], 1, BASE);
    const fresh = doc([rec('new', BASE + 60_000)], 2, BASE + 50_000);

    const merged = mergeDocs(old, fresh);
    expect(merged.epoch).toBe(2);
    expect(merged.records.map((r) => r.id)).toEqual(['new']);
  });

  it('换代边界严格：epochAt 之前的一律不带回来', () => {
    const epochAt = BASE;
    const boundary = doc([rec('before', epochAt - 1)], 1, epochAt);
    const fresh = doc([], 2, epochAt);
    expect(mergeDocs(boundary, fresh).records).toEqual([]);
  });

  it('换代之后新记的记录会保留', () => {
    const epochAt = BASE;
    const old = doc([rec('before', epochAt - 1)], 1, epochAt);
    const fresh = doc([], 2, epochAt);
    const withNew = { ...old, records: [...old.records, rec('after', epochAt + 1)] };
    const merged = mergeDocs(withNew, fresh);
    expect(merged.records.map((r) => r.id)).toEqual(['after']);
  });

  it('合并结果与顺序无关（可交换）', () => {
    const a = doc([rec('a', BASE + 1), rec('c', BASE + 3)], 2, BASE + 3);
    const b = doc([rec('b', BASE + 2), rec('c', BASE + 3)], 1, BASE - 100);
    const ab = mergeDocs(a, b);
    const ba = mergeDocs(b, a);
    expect(ab.records.map((r) => r.id)).toEqual(ba.records.map((r) => r.id));
    expect(ab.epoch).toBe(ba.epoch);
  });

  it('记录按时间排序', () => {
    const merged = mergeDocs(doc([rec('late', BASE + 9)]), doc([rec('early', BASE + 1)]));
    expect(merged.records.map((r) => r.id)).toEqual(['early', 'late']);
  });
});

describe('mergeAll', () => {
  it('忽略代数，全部求并集', () => {
    const merged = mergeAll(doc([rec('a', BASE - 9999)], 1, BASE - 9999), doc([rec('b', BASE)], 5, BASE));
    expect(merged.records.map((r) => r.id)).toEqual(['a', 'b']);
    expect(merged.epoch).toBe(5);
  });
});

describe('normalizeDoc', () => {
  it('坏字段回落到保守值', () => {
    const { doc: cleaned } = normalizeDoc({ epoch: 'x', records: null });
    expect(cleaned.epoch).toBe(0);
    expect(cleaned.records).toEqual([]);
  });

  it('非对象输入不抛错', () => {
    expect(() => normalizeDoc('nonsense')).not.toThrow();
    expect(() => normalizeDoc(null)).not.toThrow();
  });
});

describe('docFromRecords / 比较', () => {
  it('按时间排序并带上代数信息', () => {
    const built = docFromRecords([rec('b', BASE + 2), rec('a', BASE + 1)], {
      epoch: 3,
      epochAt: BASE,
      device: 'dev-b',
    });
    expect(built.records.map((r) => r.id)).toEqual(['a', 'b']);
    expect(built.epoch).toBe(3);
    expect(built.device).toBe('dev-b');
  });

  it('sameRecords 对内容敏感', () => {
    const a = [rec('a', BASE)];
    const b = [{ ...rec('a', BASE), words: 5, exp: 50 }];
    expect(sameRecords(a, a)).toBe(true);
    expect(sameRecords(a, b)).toBe(false);
    expect(sameRecordIds(a, b)).toBe(true);
  });
});
