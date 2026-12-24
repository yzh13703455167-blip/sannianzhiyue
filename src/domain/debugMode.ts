import type { TrainRecord } from './records';
/**
 * 调试模式：默认关闭、只存在本机。
 * 从左上角菜单显式打开。旧开关仅保留作兼容，不再用于页面入口。
 */

import { STORAGE_KEY } from '../config/variant';

export const DEBUG_KEY = `${STORAGE_KEY}/debug`;

export function isDebugEnabled(storage?: Storage): boolean {
  try {
    const store = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    return store?.getItem(DEBUG_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDebugEnabled(on: boolean, storage?: Storage): void {
  try {
    const store = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    if (!store) return;
    if (on) store.setItem(DEBUG_KEY, '1');
    else store.removeItem(DEBUG_KEY);
  } catch {
    /* ignore */
  }
}

/** 单条自定义记录上限（与 storage 校验里的上限一致） */
const MAX_PER_RECORD = 10_000;

/**
 * 把一次「跳一星」需要的经验拆成若干条调试记录。
 * 经验规则不破：每条仍然满足 exp = words × expPerWord。
 */
export function debugRecordsForExp(exp: number, now = Date.now()): Array<{
  id: string;
  date: string;
  timestamp: number;
  type: 'custom';
  words: number;
  exp: number;
  label: string;
  expPerWord: number;
  unit: string;
}> {
  const total = Number.isSafeInteger(exp) && exp > 0 && exp <= MAX_DEBUG_EXP ? exp : 0;
  if (!total) return [];
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const out = [];
  let left = total;
  let index = 0;
  while (left > 0) {
    const chunk = Math.min(left, MAX_PER_RECORD);
    out.push({
      id: `dbg_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}_${index}`,
      date,
      timestamp: now + index,
      type: 'custom' as const,
      words: chunk,
      exp: chunk,
      label: '调试·提升',
      expPerWord: 1,
      unit: '点',
    });
    left -= chunk;
    index += 1;
  }
  return out;
}

export const MAX_DEBUG_EXP = 10_000_000;
export function isDebugRecord(r: TrainRecord): boolean {
  return r.id.startsWith('dbg_') && r.type === 'custom' && r.unit === '点' && r.expPerWord === 1 && (r.label ?? '').startsWith('调试');
}
export function debugExperience(records: readonly TrainRecord[]): number {
  return records.filter(isDebugRecord).reduce((n, r) => n + r.exp, 0);
}
/** 只从调试记录撤回，保留真实学习。 */
export function withdrawDebugExperience(records: readonly TrainRecord[], amount: number): { records: TrainRecord[]; removed: number } {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > debugExperience(records)) return { records: [...records], removed: 0 };
  let left = amount;
  const next: TrainRecord[] = [];
  for (const r of [...records].reverse()) {
    if (!left || !isDebugRecord(r)) { next.push(r); continue; }
    const taken = Math.min(left, r.exp); left -= taken;
    if (taken < r.exp) next.push({ ...r, words: r.words - taken, exp: r.exp - taken });
  }
  next.reverse();
  return { records: next, removed: amount };
}
