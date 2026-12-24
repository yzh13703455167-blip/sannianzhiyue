/**
 * 账号级存储：每个「修行者 ID」（云端账号的 vaultId）各留一份存档副本。
 *
 * 为什么要有它：
 *  - 主存档只有一份，换账号 / 误清 / 某个 key 坏掉时可能直接「什么都没了」；
 *  - 有账号之后，数据应该跟账号走，而不是跟这台浏览器走。
 *
 * 做法刻意「只加不减」：主存档照旧读写（不动老版本兼容），
 * 另外在 `realm-vocab-trainer/v1@<账号>` 写一份副本；
 * 启动时如果主存档是空的、但账号副本还在，就用副本把主存档补回来。
 */

import { STORAGE_KEY } from '../config/variant';

const CONFIG_KEY = `${STORAGE_KEY}/cloud-config`;

/** 账号 id 只取前 24 位做 key，够区分又不会太长 */
export function accountSaveKey(accountId: string): string {
  return `${STORAGE_KEY}@${accountId.slice(0, 24)}`;
}

/** 从本机云存档配置里读出当前账号 id（没有就返回 null） */
export function currentAccountId(storage?: Storage): string | null {
  try {
    const store = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    if (!store) return null;
    const raw = store.getItem(CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { vaultId?: unknown };
    return typeof parsed.vaultId === 'string' && parsed.vaultId.length >= 16 ? parsed.vaultId : null;
  } catch {
    return null;
  }
}

export interface StoredSave {
  app: string;
  version: number;
  records: readonly unknown[];
}

/** 把当前进度镜像到账号 key 下；没有账号就什么都不做 */
export function mirrorSaveToAccount(
  payload: StoredSave,
  storage: Storage | undefined = typeof window === 'undefined' ? undefined : window.localStorage,
): void {
  if (!storage) return;
  const id = currentAccountId(storage);
  if (!id) return;
  try {
    storage.setItem(accountSaveKey(id), JSON.stringify(payload));
  } catch {
    /* 配额不足时忽略，主存档仍然安全 */
  }
}

/** 主存档丢了、账号副本还在时，用副本补齐（返回是否补过） */
export function restoreSaveFromAccount(
  storage: Storage | undefined = typeof window === 'undefined' ? undefined : window.localStorage,
): boolean {
  if (!storage) return false;
  const id = currentAccountId(storage);
  if (!id) return false;
  try {
    const main = storage.getItem(STORAGE_KEY);
    if (main) return false;
    const mirror = storage.getItem(accountSaveKey(id));
    if (!mirror) return false;
    storage.setItem(STORAGE_KEY, mirror);
    return true;
  } catch {
    return false;
  }
}
