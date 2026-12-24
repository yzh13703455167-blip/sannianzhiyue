import { describe, expect, it } from 'vitest';
import {
  FRIENDS_KEY,
  loadFriends,
  saveFriends,
  NICKNAME_KEY,
  checkNickname,
  loadNickname,
  loadPublicId,
  saveNickname,
  savePublicId,
} from './account';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

describe('昵称规则', () => {
  it('2–12 个字、不含空格、至少有一个文字或数字', () => {
    expect(checkNickname('萧炎').ok).toBe(true);
    expect(checkNickname('炎帝 123').ok).toBe(false);
    expect(checkNickname('a').ok).toBe(false);
    expect(checkNickname('一二三四五六七八九十一二三').ok).toBe(false);
    expect(checkNickname('！！！').ok).toBe(false);
    expect(checkNickname('  云韵  ').value).toBe('云韵');
  });

  it('中文按「字」计数，不是按字节', () => {
    expect(checkNickname('一二三四五六七八九十一二').ok).toBe(true);
    expect(checkNickname('一二三四五六七八九十一二三').error).toContain('12');
  });
});

describe('昵称与短 id 的本地存储', () => {
  it('存了能读回来', () => {
    const storage = memoryStorage();
    saveNickname(' 药老 ', storage);
    expect(storage.getItem(NICKNAME_KEY)).toBe('药老');
    expect(loadNickname(storage)).toBe('药老');
  });

  it('短 id 单独存，用于认领榜单里「我」那一行', () => {
    const storage = memoryStorage();
    savePublicId('abc123', storage);
    expect(loadPublicId(storage)).toBe('abc123');
  });

  it('存储不可用时返回空字符串，不抛错', () => {
    expect(loadNickname(memoryStorage())).toBe('');
    expect(loadPublicId(memoryStorage())).toBe('');
  });
});

describe('好友名单（本机）', () => {
  it('能存能读，去重前先按顺序保存', () => {
    const storage = memoryStorage();
    saveFriends(['萧炎', '药老'], storage);
    expect(loadFriends(storage)).toEqual(['萧炎', '药老']);
  });

  it('坏数据不会让页面崩', () => {
    const storage = memoryStorage();
    storage.setItem(FRIENDS_KEY, '{"oops":1}');
    expect(loadFriends(storage)).toEqual([]);
  });
});
