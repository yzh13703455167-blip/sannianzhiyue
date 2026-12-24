import { describe, expect, it } from 'vitest';
import { DAILY_LEARN_GOAL, createRecord, expFor, localDateKey, type ActionType, type TrainRecord } from './records';
import { computeStreak, computeTotals, dailyHistory, shiftDateKey, totalActiveDays } from './stats';

const TODAY = '2026-03-15';

/** 构造一条确定性的测试记录 */
function rec(
  type: ActionType,
  words: number,
  date: string,
  timestamp = Date.parse(`${date}T12:00:00`),
): TrainRecord {
  return {
    id: `${date}-${type}-${words}-${timestamp}-${Math.random().toString(36).slice(2, 7)}`,
    date,
    timestamp,
    type,
    words,
    exp: expFor(type, words),
  };
}

describe('经验规则', () => {
  it('学习 10 词 = 100 EXP，复习 10 词 = 30 EXP', () => {
    expect(expFor('learn', 10)).toBe(100);
    expect(expFor('review', 10)).toBe(30);
    expect(expFor('learn', 50)).toBe(500);
    expect(expFor('review', 50)).toBe(150);
  });

  it('单词级费率：学习 1 词 = 10 EXP，复习 1 词 = 3 EXP', () => {
    expect(expFor('learn', 1)).toBe(10);
    expect(expFor('review', 1)).toBe(3);
    expect(expFor('learn', 3)).toBe(30);
    expect(expFor('review', 7)).toBe(21);
  });

  it('createRecord 生成带本地自然日与正确经验的记录', () => {
    const at = Date.parse('2026-03-15T23:30:00');
    const learn = createRecord('learn', 10, at);
    const review = createRecord('review', 10, at);
    expect(learn.date).toBe(localDateKey(at));
    expect(learn.exp).toBe(100);
    expect(learn.words).toBe(10);
    expect(review.exp).toBe(30);
    expect(learn.id).not.toBe(review.id);
  });

  it('createRecord 支持一次只记一个单词', () => {
    const at = Date.parse('2026-03-15T09:00:00');
    const learn = createRecord('learn', 1, at);
    const review = createRecord('review', 1, at);
    expect(learn.words).toBe(1);
    expect(learn.exp).toBe(10);
    expect(review.words).toBe(1);
    expect(review.exp).toBe(3);
  });

  it('批次记账等价于连点 N 次', () => {
    const at = Date.parse('2026-03-15T09:00:00');
    const one = createRecord('learn', 10, at, 5);
    expect(one.words).toBe(50);
    expect(one.exp).toBe(500);
    expect(one.exp).toBe(expFor('learn', 50));
  });
});

describe('统计汇总', () => {
  const records = [
    rec('learn', 10, TODAY),
    rec('learn', 10, TODAY),
    rec('learn', 10, TODAY),
    rec('review', 10, TODAY),
    rec('review', 10, TODAY),
    rec('learn', 20, '2026-03-14'),
    rec('review', 30, '2026-03-13'),
  ];

  const totals = computeTotals(records, TODAY);

  it('累计经验 = 学习 50 + 复习 20 ... 逐条累加', () => {
    const expected = 3 * 100 + 2 * 30 + 2 * 100 + 3 * 30;
    expect(totals.exp).toBe(expected);
  });

  it('今日新词、今日复习与每日目标', () => {
    expect(totals.todayLearnWords).toBe(30);
    expect(totals.todayReviewWords).toBe(20);
    expect(totals.todayExp).toBe(3 * 100 + 2 * 30);
    expect(totals.dailyGoalReached).toBe(false);
    expect(totals.dailyGoalRemaining).toBe(DAILY_LEARN_GOAL - 30);
    expect(totals.dailyGoalRatio).toBeCloseTo(30 / 50, 6);
  });

  it('达到 50 词后标记目标完成，且允许继续累积', () => {
    const more = [...records, rec('learn', 10, TODAY), rec('learn', 10, TODAY)];
    const t = computeTotals(more, TODAY);
    expect(t.todayLearnWords).toBe(50);
    expect(t.dailyGoalReached).toBe(true);
    expect(t.dailyGoalRemaining).toBe(0);
    expect(t.dailyGoalRatio).toBe(1);

    const beyond = computeTotals([...more, rec('learn', 10, TODAY)], TODAY);
    expect(beyond.todayLearnWords).toBe(60);
    expect(beyond.dailyGoalReached).toBe(true);
    expect(beyond.dailyGoalRatio).toBe(1);
    expect(beyond.exp).toBe(t.exp + 100);
  });

  it('总学习次数与总复习次数按操作次数统计', () => {
    expect(totals.learnCount).toBe(4);
    expect(totals.reviewCount).toBe(3);
  });

  it('空记录时全部为 0', () => {
    const t = computeTotals([], TODAY);
    expect(t.exp).toBe(0);
    expect(t.learnCount).toBe(0);
    expect(t.firstTimestamp).toBeNull();
  });
});

describe('连续修炼天数', () => {
  it('连续三天（含今天）为 3', () => {
    const records = [rec('learn', 10, TODAY), rec('review', 10, '2026-03-14'), rec('learn', 10, '2026-03-13')];
    expect(computeStreak(records, TODAY)).toBe(3);
  });

  it('今天还没修炼时，从昨天往前算，不清零', () => {
    const records = [rec('learn', 10, '2026-03-14'), rec('learn', 10, '2026-03-13')];
    expect(computeStreak(records, TODAY)).toBe(2);
  });

  it('中间断档则只统计连续段', () => {
    const records = [rec('learn', 10, TODAY), rec('learn', 10, '2026-03-13')];
    expect(computeStreak(records, TODAY)).toBe(1);
  });

  it('只有学习或只有复习都算修炼一天', () => {
    expect(computeStreak([rec('review', 10, TODAY)], TODAY)).toBe(1);
    expect(computeStreak([rec('learn', 10, TODAY)], TODAY)).toBe(1);
  });

  it('无记录为 0', () => {
    expect(computeStreak([], TODAY)).toBe(0);
  });

  it('日期位移跨月跨年正确', () => {
    expect(shiftDateKey('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDateKey('2026-01-01', -1)).toBe('2025-12-31');
    expect(shiftDateKey('2024-03-01', -1)).toBe('2024-02-29');
  });
});

describe('历史每日记录', () => {
  it('按日期倒序聚合同一天的多次操作', () => {
    const records = [
      rec('learn', 10, '2026-03-13'),
      rec('learn', 10, TODAY),
      rec('review', 20, TODAY),
      rec('learn', 20, '2026-03-14'),
    ];
    const history = dailyHistory(records);
    expect(history.map((d) => d.date)).toEqual(['2026-03-15', '2026-03-14', '2026-03-13']);

    const today = history[0]!;
    expect(today.learnWords).toBe(10);
    expect(today.reviewWords).toBe(20);
    expect(today.learnCount).toBe(1);
    expect(today.reviewCount).toBe(1);
    expect(today.exp).toBe(100 + 60);

    expect(totalActiveDays(records)).toBe(3);
  });
});

describe('番茄钟时长统计', () => {
  it('custom + 分钟 记为修炼时长，不计入新词', () => {
    const today = '2026-03-15';
    const records = [
      { id: 'f1', date: today, timestamp: 1, type: 'custom' as const, words: 25, exp: 250, label: '六级单词', expPerWord: 10, unit: '分钟' },
      { id: 'f2', date: today, timestamp: 2, type: 'custom' as const, words: 45, exp: 450, label: '听力', expPerWord: 10, unit: '分钟' },
      { id: 'l1', date: today, timestamp: 3, type: 'learn' as const, words: 10, exp: 100 },
    ];
    const totals = computeTotals(records, today);
    expect(totals.focusMinutes).toBe(70);
    expect(totals.todayFocusMinutes).toBe(70);
    expect(totals.todayLearnWords).toBe(10);
    expect(totals.exp).toBe(800);
  });

  it('别的自定义记录（按次）不算时长', () => {
    const today = '2026-03-15';
    const records = [
      { id: 'c1', date: today, timestamp: 1, type: 'custom' as const, words: 1, exp: 30, label: '拉伸', expPerWord: 30, unit: '次' },
    ];
    const totals = computeTotals(records, today);
    expect(totals.focusMinutes).toBe(0);
    expect(totals.todayFocusMinutes).toBe(0);
  });
});
