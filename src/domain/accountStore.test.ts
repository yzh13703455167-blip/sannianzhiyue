import { describe, expect, it } from 'vitest';
import { STORAGE_KEY } from '../config/variant';
import { accountSaveKey, currentAccountId, mirrorSaveToAccount, restoreSaveFromAccount } from './accountStore';

function memory(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

const CONFIG_KEY = `${STORAGE_KEY}/cloud-config`;
const ACCOUNT = 'abcdef0123456789abcdef';

function withAccount(storage: Storage) {
  storage.setItem(CONFIG_KEY, JSON.stringify({ vaultId: ACCOUNT }));
}

describe('账号级存档', () => {
  it('没有账号时不写副本', () => {
    const storage = memory();
    mirrorSaveToAccount({ app: 'x', version: 2, records: [] }, storage);
    expect(storage.getItem(accountSaveKey(ACCOUNT))).toBeNull();
    expect(currentAccountId(storage)).toBeNull();
  });

  it('有账号时把存档写到账号 key 下', () => {
    const storage = memory();
    withAccount(storage);
    mirrorSaveToAccount({ app: 'x', version: 2, records: [{ id: '1' }] }, storage);
    const raw = storage.getItem(accountSaveKey(ACCOUNT));
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!).records).toHaveLength(1);
  });

  it('主存档被清掉后，能从账号副本补回来', () => {
    const storage = memory();
    withAccount(storage);
    mirrorSaveToAccount({ app: 'x', version: 2, records: [{ id: 'keep' }] }, storage);
    expect(restoreSaveFromAccount(storage)).toBe(true);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).records[0].id).toBe('keep');
  });

  it('主存档还在时不覆盖它', () => {
    const storage = memory();
    withAccount(storage);
    storage.setItem(STORAGE_KEY, JSON.stringify({ app: 'x', version: 2, records: [{ id: 'main' }] }));
    mirrorSaveToAccount({ app: 'x', version: 2, records: [{ id: 'mirror' }] }, storage);
    expect(restoreSaveFromAccount(storage)).toBe(false);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).records[0].id).toBe('main');
  });

  it('账号 id 太短不认，避免拿垃圾数据当账号', () => {
    const storage = memory();
    storage.setItem(CONFIG_KEY, JSON.stringify({ vaultId: 'short' }));
    expect(currentAccountId(storage)).toBeNull();
  });
});
