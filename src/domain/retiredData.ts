import type { TrainRecord } from './records';
/** 清理已下线模块的独立存储；正式与测试存档、学习记录和快照不受影响。 */
export function removeRetiredData(storage?: Storage): void {
  try {
    const store = storage ?? window.localStorage;
    for (const base of ['realm-vocab-trainer/v1', 'realm-vocab-trainer/test-v1']) {
      for (const suffix of ['/inventory', '/shop', '/combat-loadout']) store.removeItem(base + suffix);
    }
  } catch { /* 浏览器存储不可用时不阻断学习。 */ }
}

/** 旧版可选字段已停用，仅移除该字段，学习记录原值保持不变。 */
export function stripRetiredRecordFields(record: TrainRecord): TrainRecord {
  const copy = { ...record } as TrainRecord & { advanceCosts?: unknown };
  delete copy.advanceCosts;
  return copy;
}
