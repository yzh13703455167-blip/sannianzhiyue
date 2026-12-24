import { describe, expect, it } from 'vitest';
import { focusSummary, minutesByDate } from './focusStats';
import type { TrainRecord } from './records';

const today = '2026-03-15';

function focus(date: string, minutes: number, label = '六级单词', hour = 20): TrainRecord {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return {
    id: `${date}-${minutes}-${label}-${hour}`,
    date,
    timestamp: new Date(y, m - 1, d, hour, 0, 0).getTime(),
    type: 'custom',
    words: minutes,
    exp: minutes * 10,
    label,
    expPerWord: 10,
    unit: '分钟',
  };
}

describe('按天汇总', () => {
  it('只统计分钟制的番茄钟，按天累加', () => {
    const map = minutesByDate([
      focus(today, 25),
      focus(today, 50),
      focus('2026-03-14', 30),
      { id: 'l1', date: today, timestamp: 1, type: 'learn', words: 10, exp: 100 },
      { id: 'c1', date: today, timestamp: 2, type: 'custom', words: 3, exp: 30, label: '拉伸', expPerWord: 10, unit: '次' },
    ]);
    expect(map.get(today)).toBe(75);
    expect(map.get('2026-03-14')).toBe(30);
    expect(map.size).toBe(2);
  });
});

describe('修行录摘要', () => {
  const records = [
    focus(today, 50, '六级单词', 20),
    focus('2026-03-14', 95, '六级单词', 9),
    focus('2026-03-13', 25, '听力精听', 21),
    focus('2026-03-12', 120, '六级单词', 15),
    focus('2026-03-09', 60, '听力精听', 8),
  ];

  it('今日/本周/累计与轮数', () => {
    const summary = focusSummary(records, today);
    expect(summary.todayMinutes).toBe(50);
    expect(summary.todaySessions).toBe(1);
    expect(summary.totalMinutes).toBe(350);
    expect(summary.totalSessions).toBe(5);
    expect(summary.weekMinutes).toBe(350);
    expect(summary.activeDays).toBe(5);
  });

  it('近 7 天固定 7 格，末尾是今天', () => {
    const summary = focusSummary(records, today);
    expect(summary.last7).toHaveLength(7);
    expect(summary.last7[6]!.date).toBe(today);
    expect(summary.last7[6]!.minutes).toBe(50);
    expect(summary.last7[0]!.date).toBe('2026-03-09');
  });

  it('分类合并到最多 5 段，并给出占比', () => {
    const many = [
      focus(today, 10, 'A'),
      focus(today, 10, 'B'),
      focus(today, 10, 'C'),
      focus(today, 10, 'D'),
      focus(today, 10, 'E'),
      focus(today, 10, 'F'),
    ];
    const summary = focusSummary(many, today);
    expect(summary.categories).toHaveLength(5);
    expect(summary.categories[4]!.label).toBe('其他');
    expect(summary.categories.reduce((sum, c) => sum + c.minutes, 0)).toBe(60);
  });

  it('24 小时分布按开始时间落桶', () => {
    const summary = focusSummary(records, today);
    expect(summary.hourHistogram[20]).toBe(50);
    expect(summary.hourHistogram[9]).toBe(95);
    expect(summary.hourHistogram[3]).toBe(0);
  });

  it('月度四周覆盖月末，并排除未来天数与以前年份', () => {
    const { calendar } = focusSummary([
      focus('2024-01-01', 25), focus('2024-02-07', 10), focus('2024-02-08', 20),
      focus('2024-02-15', 30), focus('2024-02-22', 40), focus('2024-02-29', 60),
      focus('2024-03-01', 70), focus('2023-02-25', 90),
    ], '2024-02-28');
    expect(calendar.weeks.map(period => period.minutes)).toEqual([10, 20, 30, 40]);
    expect(calendar.weeks[3]?.range).toBe('2/22–2/29');
    expect(calendar.months.map(period => [period.label, period.minutes])).toEqual([['1月',25],['2月',100]]);
    expect(focusSummary([focus('2026-03-31', 30)], '2026-03-31').calendar.weeks[3]?.minutes).toBe(30);
  });

  it('空记录不会崩', () => {
    const summary = focusSummary([], today);
    expect(summary.totalMinutes).toBe(0);
    expect(summary.categories).toEqual([]);
    expect(summary.last7.every((d) => d.minutes === 0)).toBe(true);
  });
});
