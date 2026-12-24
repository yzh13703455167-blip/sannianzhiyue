/**
 * 当前修炼板块的本地偏好。
 *
 * 只影响「首页显示哪一组按钮」，不进入存档、不影响经验与境界，
 * 所以放在独立的 localStorage key 里，丢了也只是回到英语板块。
 */

import { BOARD_STORAGE_KEY } from '../config/variant';
import type { Board } from './records';

export const DEFAULT_BOARD: Board = 'english';

function safeStorage(storage?: Storage): Storage | undefined {
  if (storage) return storage;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return undefined;
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function isBoard(value: unknown): value is Board {
  return value === 'english' || value === 'body';
}

export function loadBoard(storage?: Storage): Board {
  const store = safeStorage(storage);
  if (!store) return DEFAULT_BOARD;
  try {
    const raw = store.getItem(BOARD_STORAGE_KEY);
    return isBoard(raw) ? raw : DEFAULT_BOARD;
  } catch {
    return DEFAULT_BOARD;
  }
}

export function saveBoard(board: Board, storage?: Storage): void {
  const store = safeStorage(storage);
  if (!store) return;
  try {
    store.setItem(BOARD_STORAGE_KEY, board);
  } catch {
    /* ignore */
  }
}
