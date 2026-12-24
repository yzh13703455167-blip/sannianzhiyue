import { describe, expect, it } from 'vitest';
import { FINAL_EXP } from '../data/realms';
import { levelForExp } from './realm';
import { expFor, type ActionType, type TrainRecord } from './records';
import {
  SAVE_APP_ID,
  SAVE_VERSION,
  buildSaveFile,
  importFromText,
  parseSaveFile,
  serializeSave,
} from './storage';

let counter = 0;
function rec(type: ActionType, words: number, date: string, timestamp?: number): TrainRecord {
  counter += 1;
  const ts = timestamp ?? Date.parse(`${date}T09:00:00`) + counter * 2000;
  return {
    id: `test-${counter}`,
    date,
    timestamp: ts,
    type,
    words,
    exp: expFor(type, words),
  };
}

const sample = [
  rec('learn', 10, '2026-03-13'),
  rec('review', 10, '2026-03-13'),
  rec('learn', 20, '2026-03-14'),
  rec('review', 30, '2026-03-15'),
];

describe('导出', () => {
  it('导出的是带标识、版本、摘要与记录的完整结构', () => {
    const file = buildSaveFile(sample);
    expect(file.app).toBe(SAVE_APP_ID);
    expect(file.version).toBe(SAVE_VERSION);
    expect(file.records).toHaveLength(sample.length);
    expect(file.summary.exp).toBe(100 + 30 + 200 + 90);
    expect(file.summary.learnWords).toBe(30);
    expect(file.summary.reviewWords).toBe(40);
    expect(file.summary.finalExp).toBe(FINAL_EXP);
  });

  it('凭经验推导出的摘要境界与 realm 模块一致', () => {
    const file = buildSaveFile(sample);
    const expected = levelForExp(file.summary.exp);
    expect(file.summary.levelIndex).toBe(expected.index);
    expect(file.summary.levelName).toContain(expected.name);
  });

  it('导出的记录按时间升序排列', () => {
    const shuffled = [sample[2]!, sample[0]!, sample[3]!, sample[1]!];
    const file = buildSaveFile(shuffled);
    const times = file.records.map((r) => r.timestamp);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });
});

describe('导入：正常往返', () => {
  it('导出再导入，记录完全一致', () => {
    const text = serializeSave(sample);
    const result = importFromText(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.records).toHaveLength(sample.length);
    expect(result.records.map((r) => r.id)).toEqual(buildSaveFile(sample).records.map((r) => r.id));
    expect(result.records.map((r) => r.exp)).toEqual(buildSaveFile(sample).records.map((r) => r.exp));
  });

  it('抵达终点的完整存档可以导入，并被判定为已至斗帝', () => {
    // 每条约 100 EXP，条数按终点经验推导，直到累计经验越过终点
    const fullCount = Math.ceil(FINAL_EXP / 100);
    const records: TrainRecord[] = [];
    for (let i = 0; i < fullCount; i += 1) {
      records.push({
        id: `full-${i}`,
        date: '2026-03-15',
        timestamp: Date.parse('2026-03-15T09:00:00') + i * 2000,
        type: 'learn',
        words: 10,
        exp: 100,
      });
    }
    const result = parseSaveFile(buildSaveFile(records), '2026-03-15');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.records).toHaveLength(fullCount);
    expect(buildSaveFile(result.records).summary.exp).toBeGreaterThanOrEqual(FINAL_EXP);
    expect(buildSaveFile(result.records).summary.ascended).toBe(true);
  });
});

describe('导入：拒绝错误存档', () => {
  const base = () => JSON.parse(serializeSave(sample)) as Record<string, unknown>;

  const expectRejected = (raw: unknown, keyword: string) => {
    const result = parseSaveFile(raw);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join(' | ')).toContain(keyword);
  };

  it('非对象', () => {
    expectRejected([1, 2, 3], '不是合法的对象');
    expectRejected('hello', '不是合法的对象');
  });

  it('标识与版本不符', () => {
    const bad = base();
    bad.app = 'other-app';
    expectRejected(bad, '存档标识不匹配');

    const badVersion = base();
    badVersion.version = 99;
    expectRejected(badVersion, '更新的版本');
  });

  it('缺少 records 数组', () => {
    const bad = base();
    delete bad.records;
    expectRejected(bad, '缺少 records 数组');
  });

  it('经验与操作规则不符（防篡改）', () => {
    const bad = base();
    (bad.records as Array<Record<string, unknown>>)[0]!.exp = 9999;
    expectRejected(bad, '经验与');
  });

  it('单词数量必须是正整数', () => {
    for (const words of [0, -10, 1.5]) {
      const bad = base();
      (bad.records as Array<Record<string, unknown>>)[0]!.words = words;
      expectRejected(bad, '整数');
    }
  });

  it('单词数量超过上限会被拒绝', () => {
    const bad = base();
    (bad.records as Array<Record<string, unknown>>)[0]!.words = 10_000_000;
    (bad.records as Array<Record<string, unknown>>)[0]!.exp = 100_000_000;
    expectRejected(bad, '整数');
  });

  it('非法操作类型', () => {
    const bad = base();
    (bad.records as Array<Record<string, unknown>>)[0]!.type = 'cheat';
    expectRejected(bad, 'type 必须是');
  });

  it('非法日期', () => {
    const bad = base();
    (bad.records as Array<Record<string, unknown>>)[0]!.date = '2026-13-45';
    expectRejected(bad, 'date 非法');
  });

  it('id 重复', () => {
    const bad = base();
    const records = bad.records as Array<Record<string, unknown>>;
    records[1]!.id = records[0]!.id;
    expectRejected(bad, 'id 重复');
  });

  it('summary 与记录重新计算的结果不一致（防篡改经验）', () => {
    const bad = base();
    (bad.summary as Record<string, unknown>).exp = 999999;
    expectRejected(bad, 'summary.exp 与记录计算结果不一致');
  });

  it('summary 里的终点经验与当前版本不同只提示，不拒绝', () => {
    // 境界体系换过（万相 → 斗破），旧存档的 finalExp 必然不同，不能因此判为损坏
    const bad = base();
    (bad.summary as Record<string, unknown>).finalExp = 50000;
    const result = parseSaveFile(bad);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings.some((w) => w.includes('终点经验'))).toBe(true);
  });

  it('JSON 语法错误', () => {
    const result = importFromText('{ not json ');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toContain('JSON 解析失败');
  });

  it('拒绝整份存档，不会部分接受', () => {
    const bad = base();
    (bad.records as Array<Record<string, unknown>>)[3]!.exp = 1;
    const result = parseSaveFile(bad);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.length).toBeGreaterThan(0);
  });
});

describe('导入：容忍与提示', () => {
  it('缺少 summary 时按记录重新计算并接受', () => {
    const raw = JSON.parse(serializeSave(sample)) as Record<string, unknown>;
    delete raw.summary;
    const result = parseSaveFile(raw);
    expect(result.ok).toBe(true);
  });

  it('经验超过终点时给出提示但接受存档', () => {
    const raw = JSON.parse(serializeSave(sample)) as Record<string, unknown>;
    raw.records = [
      ...(raw.records as unknown[]),
      // 每条约 100 EXP，条数按终点经验推导，保证累计经验确实超过体系终点
      ...Array.from({ length: Math.ceil(FINAL_EXP / 100) + 20 }, (_, i) => ({
        id: `over-${i}`,
        date: '2026-03-15',
        timestamp: Date.parse('2026-03-15T09:00:00') + 1_000_000 + i * 2000,
        type: 'learn',
        words: 10,
        exp: 100,
      })),
    ];
    const file = buildSaveFile(raw.records as TrainRecord[]);
    // 手动把 summary 换成与 records 一致的值，专注于超终点提示
    const result = parseSaveFile(file, '2026-03-15');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings.join(' ')).toContain('超过体系终点');
  });
});
