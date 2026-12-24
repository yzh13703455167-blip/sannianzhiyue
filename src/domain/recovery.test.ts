import { describe, expect, it } from 'vitest';
import { expFor } from './records';
import { salvageRecords } from './recovery';

const rec = (over: Record<string, unknown> = {}) => ({
  id: 'a',
  date: '2026-03-15',
  timestamp: Date.parse('2026-03-15T09:00:00'),
  type: 'learn',
  words: 10,
  exp: 100,
  ...over,
});

describe('尽力抢救', () => {
  it('正常存档原样救回', () => {
    const r = salvageRecords({ records: [rec({ id: '1' }), rec({ id: '2', type: 'review', exp: 30 })] });
    expect(r.kept).toBe(2);
    expect(r.dropped).toBe(0);
    expect(r.records[0]!.exp).toBe(100);
    expect(r.records[1]!.exp).toBe(30);
  });

  it('直接传数组也能救', () => {
    expect(salvageRecords([rec({ id: '1' })]).kept).toBe(1);
  });

  it('经验一律重算，不采信存档里写的值', () => {
    const r = salvageRecords({ records: [rec({ exp: 999999 })] });
    expect(r.kept).toBe(1);
    expect(r.records[0]!.exp).toBe(100);
  });

  it('只丢弃坏的那几条，好的照常留下', () => {
    const r = salvageRecords({
      records: [
        rec({ id: '1' }),
        null,
        rec({ id: '2', type: '作弊' }),
        rec({ id: '3', words: 0 }),
        'x',
        rec({ id: '4', words: 20, exp: 200 }),
      ],
    });
    expect(r.kept).toBe(2);
    expect(r.dropped).toBe(4);
    expect(r.notes.length).toBeGreaterThan(0);
    expect(r.records.map((x) => x.words)).toEqual([10, 20]);
  });

  it('结构变了也能救：字段换名 / 缺字段 / 类型写成中文', () => {
    const r = salvageRecords({
      records: [
        { id: '1', at: Date.parse('2026-03-15T09:00:00'), type: '学习', count: 10 },
        { id: '2', timestamp: Date.parse('2026-03-14T09:00:00'), type: 'review', numWords: 30 },
        { id: '3', date: '2026-03-13', type: 'learn', wordCount: 10 },
      ],
    });
    expect(r.kept).toBe(3);
    expect(r.records.map((x) => x.type)).toEqual(['learn', 'review', 'learn']);
    expect(r.records.every((x) => x.exp === expFor(x.type, x.words))).toBe(true);
  });

  it('缺少 id 会补一个，重复 id 会被拆开', () => {
    const r = salvageRecords({
      records: [
        { timestamp: 1_700_000_000_000, type: 'learn', words: 10 },
        rec({ id: 'dup' }),
        rec({ id: 'dup', timestamp: 1_700_000_100_000 }),
      ],
    });
    expect(r.kept).toBe(3);
    expect(new Set(r.records.map((x) => x.id)).size).toBe(3);
  });

  it('单词数量是 1 到上限之间任意整数都合法（一词按钮会产生这种记录）', () => {
    const r = salvageRecords({
      records: [
        rec({ id: '1', timestamp: 1_700_000_000_000, type: 'learn', words: 1, exp: 10 }),
        // 复习 1 词 = 3 EXP
        rec({ id: '2', timestamp: 1_700_000_100_000, type: 'review', words: 1, exp: 3 }),
        // 存档里写的 exp 故意不对，抢救时应按 7 × 3 重算
        rec({ id: '3', timestamp: 1_700_000_200_000, type: 'review', words: 7, exp: 999 }),
      ],
    });
    expect(r.kept).toBe(3);
    expect(r.records.map((x) => x.words)).toEqual([1, 1, 7]);
    expect(r.records.map((x) => x.exp)).toEqual([10, 3, 21]);
  });

  it('挡住夸张的单词数量', () => {
    const r = salvageRecords({ records: [rec({ words: 10_000_000, exp: 100 })] });
    expect(r.kept).toBe(0);
    expect(r.dropped).toBe(1);
  });

  it('时间无法识别时丢弃该条，不会瞎猜', () => {
    const r = salvageRecords({ records: [{ id: '1', type: 'learn', words: 10 }] });
    expect(r.kept).toBe(0);
    expect(r.notes.join(' ')).toContain('时间');
  });

  it('完全不成形的输入返回 0 条而不是抛错', () => {
    expect(salvageRecords('乱码').kept).toBe(0);
    expect(salvageRecords(null).kept).toBe(0);
    expect(salvageRecords({}).kept).toBe(0);
    expect(salvageRecords({ records: 'not-an-array' }).kept).toBe(0);
  });

  it('救回后按时间升序排列，日期由时间戳重新推出', () => {
    const r = salvageRecords({
      records: [
        rec({ id: '1', timestamp: Date.parse('2026-03-15T09:00:00') }),
        rec({ id: '2', timestamp: Date.parse('2026-03-13T09:00:00'), date: '乱写的日期' }),
      ],
    });
    expect(r.notes.length).toBe(0);
    expect(r.records.map((x) => x.date)).toEqual(['2026-03-13', '2026-03-15']);
  });

  it('单词数量缺失时，退而从经验反推', () => {
    const r = salvageRecords({
      records: [{ id: '1', timestamp: Date.parse('2026-03-15T09:00:00'), type: 'review', exp: 90 }],
    });
    expect(r.kept).toBe(1);
    expect(r.records[0]!.words).toBe(30);
    expect(r.records[0]!.exp).toBe(90);
  });
});
