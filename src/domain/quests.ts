/**
 * 每日任务与成就。
 *
 * 每日任务：当天可领一次（按本地日期重置）。
 * 成就：可以反复完成，记录完成次数；只记录达成状态。
 *
 * 判定全部来自记录本身（不额外记账）：
 *   - 「晨修」：当天有一次在 08:00 前开始的修炼
 *   - 「夜修」：当天有一次在 20:00 后开始的修炼
 *   - 成就《晨钟暮鼓》：同一天里晨修和夜修都做过，算完成一次
 */

import { STORAGE_KEY } from '../config/variant';
import { localDateKey, type TrainRecord } from './records';

export const QUESTS_KEY = `${STORAGE_KEY}/quests`;


export interface QuestState {
  /** 每日任务领到哪天为止：{ '2026-03-15': ['morning'] } */
  claimed: Record<string, string[]>;
  /** 成就是否已确认记录 */
  achievementRewarded: boolean;
}

export function emptyQuestState(): QuestState {
  return { claimed: {}, achievementRewarded: false };
}

function storageOf(storage?: Storage): Storage | undefined {
  if (storage) return storage;
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function loadQuestState(storage?: Storage): QuestState {
  const store = storageOf(storage);
  if (!store) return emptyQuestState();
  try {
    const raw = store.getItem(QUESTS_KEY);
    if (!raw) return emptyQuestState();
    const parsed = JSON.parse(raw) as Partial<QuestState>;
    const claimed: Record<string, string[]> = {};
    for (const [date, ids] of Object.entries(parsed.claimed ?? {})) {
      if (Array.isArray(ids)) claimed[date] = ids.filter((id): id is string => typeof id === 'string');
    }
    return { claimed, achievementRewarded: parsed.achievementRewarded === true };
  } catch {
    return emptyQuestState();
  }
}

export function saveQuestState(state: QuestState, storage?: Storage): void {
  const store = storageOf(storage);
  if (!store) return;
  try {
    store.setItem(QUESTS_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

/** 每日任务的「一天」从凌晨 4 点算起：0–4 点算前一天 */
export function questDayKey(now = Date.now()): string {
  return localDateKey(now - 4 * 3_600_000);
}

/** 番茄钟记录才是「一次修炼」 */
function sessions(records: readonly TrainRecord[]): TrainRecord[] {
  return records.filter((r) => r.type === 'custom' && r.unit === '分钟');
}

function hourOf(record: TrainRecord): number {
  return new Date(record.timestamp).getHours();
}

export interface DailyQuest {
  id: string;
  title: string;
  desc: string;
  /** 今日进度（0..目标值） */
  progress: number;
  target: number;
  /** 今日是否满足条件 */
  done: boolean;
  /** 今天是否已经领过 */
  claimed: boolean;
  
}

interface TaskDef {
  id: string;
  title: string;
  desc: string;
  target: number;
  /** 今日进度 */
  measure: (todaySessions: readonly TrainRecord[]) => number;
}

/** 任务池：每天固定「晨钟」+ 从其余里轮换 2 个 */
const TASK_POOL: TaskDef[] = [
  {
    id: 'morning',
    title: '晨钟初鸣',
    desc: '破晓前入定，在 08:00 前开始并完成一次修炼',
    target: 1,
    measure: (sessions) => (sessions.some((r) => hourOf(r) < 8) ? 1 : 0),
  },
  {
    id: 'night',
    title: '暮鼓归息',
    desc: '入夜再修一轮，在 20:00 后开始并完成一次修炼',
    target: 1,
    measure: (sessions) => (sessions.some((r) => hourOf(r) >= 20) ? 1 : 0),
  },
  {
    id: 'long',
    title: '一炷香',
    desc: '心无旁骛，完成一次不少于 45 分钟的修炼',
    target: 1,
    measure: (sessions) => (sessions.some((r) => r.words >= 45) ? 1 : 0),
  },
  {
    id: 'two_rounds',
    title: '两仪轮转',
    desc: '一日两轮，今日完成 2 次修炼',
    target: 2,
    measure: (sessions) => sessions.length,
  },
  {
    id: 'focus_90',
    title: '周天运转',
    desc: '气行一周天，今日累计修炼满 90 分钟',
    target: 90,
    measure: (sessions) => sessions.reduce((sum, r) => sum + r.words, 0),
  },
];

/** 用日期算一个稳定的种子，保证同一天抽到的任务不变 */
function seedOf(date: string): number {
  let hash = 0;
  for (const ch of date) hash = (hash * 31 + ch.charCodeAt(0)) % 100_000;
  return hash;
}

function pickDaily(date: string): TaskDef[] {
  const rest = TASK_POOL.filter((task) => task.id !== 'morning');
  const seed = seedOf(date);
  const start = seed % rest.length;
  const picked = [rest[start]!, rest[(start + 1) % rest.length]!];
  return [TASK_POOL[0]!, ...picked];
}

export function dailyQuests(records: readonly TrainRecord[], state: QuestState, today = questDayKey()): DailyQuest[] {
  const todaySessions = sessions(records).filter((r) => r.date === today);
  const claimed = state.claimed[today] ?? [];
  return pickDaily(today).map((task) => {
    const progress = Math.min(task.target, task.measure(todaySessions));
    return {
      id: task.id,
      title: task.title,
      desc: task.desc,
      progress,
      target: task.target,
      done: progress >= task.target,
      claimed: claimed.includes(task.id),
    };
  });
}

export interface Achievement {
  id: string;
  title: string;
  desc: string;
  /** 已完成的次数（可以反复达成） */
  count: number;
  /** 是否已确认记录 */
  rewarded: boolean;
  
}

/** 同一天既有晨修又有夜修 → 完成一次《晨钟暮鼓》 */
export function morningEveningDays(records: readonly TrainRecord[]): string[] {
  const byDate = new Map<string, { morning: boolean; evening: boolean }>();
  for (const record of sessions(records)) {
    const entry = byDate.get(record.date) ?? { morning: false, evening: false };
    const hour = hourOf(record);
    if (hour < 8) entry.morning = true;
    if (hour >= 20) entry.evening = true;
    byDate.set(record.date, entry);
  }
  return [...byDate.entries()]
    .filter(([, value]) => value.morning && value.evening)
    .map(([date]) => date)
    .sort();
}

export function achievements(records: readonly TrainRecord[], state: QuestState): Achievement[] {
  const days = morningEveningDays(records);
  return [
    {
      id: 'morning_evening',
      title: '晨钟暮鼓',
      desc: '同一天里既在 08:00 前修过，也在 20:00 后修过',
      count: days.length,
      rewarded: state.achievementRewarded,
    },
  ];
}

/** 领取每日任务：返回新的状态；不满足条件或已领过就原样返回 */
export function claimDaily(state: QuestState, questId: string, today = questDayKey()): QuestState {
  const claimed = state.claimed[today] ?? [];
  if (claimed.includes(questId)) return state;
  return { ...state, claimed: { ...state.claimed, [today]: [...claimed, questId] } };
}

/** 确认成就达成 */
export function claimAchievement(state: QuestState): QuestState {
  if (state.achievementRewarded) return state;
  return { ...state, achievementRewarded: true };
}
