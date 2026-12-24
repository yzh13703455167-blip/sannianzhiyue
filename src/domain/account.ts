/**
 * 账号昵称：本机记住「我是谁」，云端用昵称全服唯一来保证一人一号。
 *
 * 身份本身不靠昵称 —— 昵称只是门牌；真正的账号 id 是云端存档的 vaultId
 * （由恢复密钥单向派生）。改昵称不会换号，只会换门牌。
 */

import { STORAGE_KEY } from '../config/variant';

export const NICKNAME_KEY = `${STORAGE_KEY}/nickname`;

export interface NicknameCheck {
  ok: boolean;
  /** 规范化后的昵称（去掉首尾空白） */
  value: string;
  /** 不通过时的原因 */
  error?: string;
}

/**
 * 昵称规则：
 *  - 2–12 个字符（中文、字母、数字都算一个字符）
 *  - 不能有空格（排行榜里会被截断，也容易被用来冒充别人）
 *  - 不能是纯符号
 */
export function checkNickname(input: string): NicknameCheck {
  const value = input.replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
  if (!value) return { ok: false, value, error: '昵称不能为空' };
  if (/\s/.test(value)) return { ok: false, value, error: '昵称里不能有空格' };
  const chars = [...value];
  if (chars.length < 2) return { ok: false, value, error: '昵称至少 2 个字' };
  if (chars.length > 12) return { ok: false, value, error: '昵称最多 12 个字' };
  if (!/[\p{L}\p{N}]/u.test(value)) return { ok: false, value, error: '昵称至少要有文字或数字' };
  return { ok: true, value };
}

export function loadNickname(storage?: Storage): string {
  try {
    const store = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    if (!store) return '';
    return store.getItem(NICKNAME_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function saveNickname(nickname: string, storage?: Storage): void {
  try {
    const store = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    if (!store) return;
    store.setItem(NICKNAME_KEY, nickname.trim());
  } catch {
    /* 存不进去就算了，下次再设 */
  }
}

/** 榜单里「我的那一行」用的短 id（由服务端按 md5 前 10 位给出） */
export const MY_PUBLIC_ID_KEY = `${STORAGE_KEY}/public-id`;

export function loadPublicId(storage?: Storage): string {
  try {
    const store = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    if (!store) return '';
    return store.getItem(MY_PUBLIC_ID_KEY) ?? '';
  } catch {
    return '';
  }
}

export function savePublicId(id: string, storage?: Storage): void {
  try {
    const store = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    if (!store) return;
    store.setItem(MY_PUBLIC_ID_KEY, id);
  } catch {
    /* ignore */
  }
}

export const FRIENDS_KEY = `${STORAGE_KEY}/friends`;

/** 好友 = 本机关注的一串昵称（初版不做服务端关系链） */
export function loadFriends(storage?: Storage): string[] {
  try {
    const store = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    if (!store) return [];
    const raw = store.getItem(FRIENDS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string').slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function saveFriends(names: string[], storage?: Storage): void {
  try {
    const store = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    if (!store) return;
    store.setItem(FRIENDS_KEY, JSON.stringify(names.slice(0, 50)));
  } catch {
    /* ignore */
  }
}
