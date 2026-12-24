import { describe, expect, it } from 'vitest';
import {
  BODY_ACTION_BUTTONS,
  buttonsForBoard,
  createRecord,
  expFor,
  isActionType,
  isBodyActionType,
  localDateKey,
  setsForRecord,
  type BodyActionType,
  type TrainRecord,
} from './records';
import { computeStreak, computeTotals, dailyHistory } from './stats';
import { MIGRATIONS, migrateSave } from './migrations';
import { parseSaveFile } from './storage';

const AT = Date.parse('2026-10-19T12:00:00');
const TODAY = localDateKey(AT);
const APP = 'realm-vocab-trainer';

function bodyRecord(type: BodyActionType, reps: number, at = AT): TrainRecord {
  return createRecord(type, reps, at);
}

describe('体修经验规则（用户给定）', () => {
  it.each([
    ['pullup', 8, 40],
    ['pushup2', 16, 48],
    ['crunch2', 16, 32],
    ['curl', 12, 48],
    ['clap', 50, 100],
    ['twist', 25, 50],
    ['grip', 10, 20],
    ['armbar', 12, 36],
    // 旧版动作仍然有效，历史记录不因新规则被改写
    ['pushup', 16, 32],
    ['crunch', 24, 24],
  ] as const)('%s %i 次 = %i EXP', (type, reps, exp) => {
    expect(expFor(type, reps)).toBe(exp);
  });

  it('八组动作的次数与经验完全按需求配置', () => {
    expect(BODY_ACTION_BUTTONS.map((b) => [b.type, b.words, expFor(b.type, b.words)])).toEqual([
      ['pullup', 8, 40],
      ['pushup2', 16, 48],
      ['crunch2', 16, 32],
      ['curl', 12, 48],
      ['clap', 50, 100],
      ['twist', 25, 50],
      ['grip', 10, 20],
      ['armbar', 12, 36],
    ]);
  });

  it('每个按钮一次 = 一组，组数按每组次数还原', () => {
    expect(setsForRecord({ type: 'pullup', words: 8 })).toBe(1);
    expect(setsForRecord({ type: 'pushup2', words: 16 })).toBe(1);
    expect(setsForRecord({ type: 'clap', words: 50 })).toBe(1);
    expect(setsForRecord({ type: 'crunch2', words: 160 })).toBe(10); // 测试版 ×10
    expect(setsForRecord({ type: 'crunch', words: 24 })).toBe(1); // 旧版一组 24 次
    expect(setsForRecord({ type: 'learn', words: 10 })).toBe(0);
  });

  it('两条板块的按钮互不混用', () => {
    expect(buttonsForBoard('english').every((b) => !isBodyActionType(b.type))).toBe(true);
    expect(buttonsForBoard('body').every((b) => isBodyActionType(b.type))).toBe(true);
    expect(buttonsForBoard('body')).toHaveLength(8);
  });

  it('新的动作类型被识别，未知类型仍被拒绝', () => {
    for (const t of [
      'pullup',
      'pushup',
      'pushup2',
      'crunch',
      'crunch2',
      'curl',
      'clap',
      'twist',
      'grip',
      'armbar',
    ]) {
      expect(isActionType(t)).toBe(true);
    }
    expect(isActionType('squat')).toBe(false);
    expect(isActionType('learn')).toBe(true);
  });
});

describe('体修统计', () => {
  it('体修经验计入总经验，但不占用每日新词目标', () => {
    const records = [bodyRecord('pullup', 8), createRecord('learn', 10, AT)];
    const totals = computeTotals(records, TODAY);

    expect(totals.exp).toBe(140);
    expect(totals.todayExp).toBe(140);
    expect(totals.todayLearnWords).toBe(10);
    expect(totals.dailyGoalReached).toBe(false);
    expect(totals.todayBodyReps).toBe(8);
    expect(totals.todayBodySets).toBe(1);
    expect(totals.todayBodyExp).toBe(40);
    expect(totals.bodyReps).toBe(8);
    expect(totals.bodySets).toBe(1);
    expect(totals.bodyByType.pullup).toBe(8);
  });

  it('六组动作分别累计，组数按点击次数算', () => {
    const records = [
      bodyRecord('pullup', 8),
      bodyRecord('pushup2', 16),
      bodyRecord('crunch2', 16),
      bodyRecord('curl', 12),
      bodyRecord('clap', 50),
      bodyRecord('twist', 25),
    ];
    const totals = computeTotals(records, TODAY);
    expect(totals.bodyReps).toBe(127);
    expect(totals.bodySets).toBe(6);
    expect(totals.bodyExp).toBe(318);
    expect(totals.todayBodyByType).toEqual({
      pullup: 8,
      pushup: 0,
      pushup2: 16,
      crunch: 0,
      crunch2: 16,
      curl: 12,
      clap: 50,
      twist: 25,
      grip: 0,
      armbar: 0,
    });
  });

  it('只有体修的那天也算连续修炼', () => {
    const records = [bodyRecord('crunch', 24)];
    expect(computeStreak(records, TODAY)).toBe(1);
  });

  it('历史记录里带体修组数、次数与经验', () => {
    const [day] = dailyHistory([bodyRecord('twist', 25)]);
    expect(day.bodyReps).toBe(25);
    expect(day.bodySets).toBe(1);
    expect(day.bodyExp).toBe(50);
    expect(day.exp).toBe(50);
    expect(day.learnWords).toBe(0);
  });
});

describe('体修存档校验', () => {
  it('体修记录能通过校验，经验按次数重算', () => {
    const records = BODY_ACTION_BUTTONS.map((b, i) =>
      createRecord(b.type, b.words, AT + i * 2000),
    );
    const result = parseSaveFile({ app: APP, version: 2, records }, TODAY);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.errors.join(' | '));
    expect(result.records.reduce((sum, r) => sum + r.exp, 0)).toBe(374);
  });

  it('旧版俯卧撑/卷腹记录仍然通过校验，经验不被追溯改写', () => {
    const records = [
      createRecord('pushup', 16, AT),
      createRecord('crunch', 24, AT + 2000),
    ];
    const result = parseSaveFile({ app: APP, version: 2, records }, TODAY);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.errors.join(' | '));
    expect(result.records.map((r) => r.exp)).toEqual([32, 24]);
  });

  it('篡改体修经验会被拒绝', () => {
    const records = [{ ...bodyRecord('pullup', 8), exp: 400 }];
    const result = parseSaveFile({ app: APP, version: 2, records }, TODAY);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toContain('经验');
  });

  it('未知的运动类型会被拒绝', () => {
    const records = [{ ...bodyRecord('pullup', 8), type: 'squat' }];
    const result = parseSaveFile({ app: APP, version: 2, records }, TODAY);
    expect(result.ok).toBe(false);
  });
});

describe('存档版本 v1 → v2', () => {
  it('注册了 1 → 2 的迁移规则', () => {
    expect(typeof MIGRATIONS[1]).toBe('function');
  });

  it('v1 存档自动升级，记录一条不少', () => {
    const v1 = {
      app: APP,
      version: 1,
      records: [
        { id: 'a', date: TODAY, timestamp: AT, type: 'learn', words: 10, exp: 100 },
      ],
    };
    const result = migrateSave(v1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.applied).toEqual([1]);
    expect(result.value.save.version).toBe(2);
    expect((result.value.save.records as TrainRecord[])[0].id).toBe('a');
  });

  it('v1 老存档与 v2 体修记录可以混存', () => {
    const records = [
      { id: 'old', date: TODAY, timestamp: AT, type: 'learn' as const, words: 10, exp: 100 },
      bodyRecord('twist', 25, AT + 2000),
    ];
    const result = parseSaveFile({ app: APP, version: 1, records }, TODAY);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.errors.join(' | '));
    expect(result.records.reduce((sum, r) => sum + r.exp, 0)).toBe(150);
  });
});
