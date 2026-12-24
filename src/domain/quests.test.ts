import { describe, expect, it } from 'vitest';
import { achievements, claimAchievement, claimDaily, dailyQuests, emptyQuestState, morningEveningDays, questDayKey } from './quests';
import type { TrainRecord } from './records';

const day = '2026-03-15';

function session(date: string, hour: number, label = '六级单词'): TrainRecord {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return {
    id: `${date}-${hour}`,
    date,
    timestamp: new Date(y, m - 1, d, hour, 0, 0).getTime(),
    type: 'custom',
    words: 25,
    exp: 250,
    label,
    expPerWord: 10,
    unit: '分钟',
  };
}

describe('每日任务', () => {
  it('08:00 前开始过一次 → 可领取', () => {
    const quests = dailyQuests([session(day, 7)], emptyQuestState(), day);
    expect(quests[0]!.done).toBe(true);
    expect(quests[0]!.claimed).toBe(false);
  });

  it('08:00 之后开始不算', () => {
    const quests = dailyQuests([session(day, 8), session(day, 9)], emptyQuestState(), day);
    expect(quests[0]!.done).toBe(false);
  });

  it('昨天的晨修不算今天', () => {
    const quests = dailyQuests([session('2026-03-14', 7)], emptyQuestState(), day);
    expect(quests[0]!.done).toBe(false);
  });

  it('领取后当天标记为已领取，第二天重新开始', () => {
    const state = claimDaily(emptyQuestState(), 'morning', day);
    expect(dailyQuests([session(day, 7)], state, day)[0]!.claimed).toBe(true);
    const next = dailyQuests([session('2026-03-16', 7)], state, '2026-03-16')[0]!;
    expect(next.claimed).toBe(false);
  });
});

describe('成就《晨钟暮鼓》', () => {
  it('同一天有晨修和夜修才算一次', () => {
    expect(morningEveningDays([session(day, 7), session(day, 21)])).toEqual([day]);
    expect(morningEveningDays([session(day, 7), session(day, 18)])).toEqual([]);
    expect(morningEveningDays([session(day, 9), session(day, 21)])).toEqual([]);
  });

  it('记录完成次数，可以多次', () => {
    const records = [session(day, 7), session(day, 21), session('2026-03-16', 6), session('2026-03-16', 22)];
    const [achievement] = achievements(records, emptyQuestState());
    expect(achievement!.count).toBe(2);
    expect(achievement!.rewarded).toBe(false);
  });

  it('首次确认只记录一次，但次数继续累计', () => {
    const records = [session(day, 7), session(day, 21)];
    const state = claimAchievement(emptyQuestState());
    expect(state.achievementRewarded).toBe(true);
    const [achievement] = achievements(records, state);
    expect(achievement!.rewarded).toBe(true);
    expect(achievement!.count).toBe(1);
    expect(claimAchievement(state)).toBe(state);
  });
});

describe('每日 04:00 刷新', () => {
  it('凌晨 0–4 点算前一天，4 点后算新的一天', () => {
    const late = new Date(2026, 2, 16, 3, 30).getTime();
    const dawn = new Date(2026, 2, 16, 4, 30).getTime();
    expect(questDayKey(late)).toBe('2026-03-15');
    expect(questDayKey(dawn)).toBe('2026-03-16');
  });

  it('凌晨领过的任务，4 点后重新可领', () => {
    const late = new Date(2026, 2, 16, 2, 0).getTime();
    const state = claimDaily(emptyQuestState(), 'morning', questDayKey(late));
    const morning = new Date(2026, 2, 16, 7, 0).getTime();
    const [quest] = dailyQuests(
      [{ id: 'x', date: '2026-03-16', timestamp: morning, type: 'custom', words: 25, exp: 250, label: 'a', expPerWord: 10, unit: '分钟' }],
      state,
      questDayKey(new Date(2026, 2, 16, 5, 0).getTime()),
    );
    expect(quest!.claimed).toBe(false);
  });
});
