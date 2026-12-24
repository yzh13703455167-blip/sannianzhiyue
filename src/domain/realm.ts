import {
  FINAL_EXP,
  LAST_LEVEL_INDEX,
  REALMS,
  type BreakthroughKind,
  type RealmLevel,
} from '../data/realms';

/** 经验值只允许是非负整数 */
export function normalizeExp(exp: number): number {
  if (!Number.isFinite(exp)) return 0;
  return Math.max(0, Math.floor(exp));
}

/**
 * 由累计经验推导当前所处的小境界序号（0 基）。
 * 规则：取满足 startExp <= exp 的最高境界；exp 恰好等于某境界门槛时，算作已突破进入该境界。
 * 经验可以超过终点，但境界停留在终点。
 */
export function levelIndexForExp(exp: number): number {
  const value = normalizeExp(exp);
  if (value >= FINAL_EXP) return LAST_LEVEL_INDEX;

  let lo = 0;
  let hi = LAST_LEVEL_INDEX;
  let found = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (REALMS[mid]!.startExp <= value) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

export function levelForExp(exp: number): RealmLevel {
  return REALMS[levelIndexForExp(exp)]!;
}

/** 是否已完成斗帝之路（累计经验达到终点） */
export function isAscended(exp: number): boolean {
  return normalizeExp(exp) >= FINAL_EXP;
}

export interface LevelProgress {
  level: RealmLevel;
  /** 当前境界内的经验 */
  gainedInLevel: number;
  /** 本境界所需经验 */
  neededInLevel: number;
  /** 本境界内完成比例 0..1 */
  ratio: number;
  /** 剩余所需经验 */
  remaining: number;
  /** 是否已抵达体系终点 */
  ascended: boolean;
  /** 距离体系终点还差多少经验 */
  remainingToFinal: number;
}

/** 计算当前境界内的进度，用于经验条渲染 */
export function progressForExp(exp: number): LevelProgress {
  const value = normalizeExp(exp);
  const level = levelForExp(value);
  const ascended = isAscended(value);

  if (ascended) {
    return {
      level,
      gainedInLevel: level.gain,
      neededInLevel: level.gain,
      ratio: 1,
      remaining: 0,
      ascended: true,
      remainingToFinal: 0,
    };
  }

  const gainedInLevel = value - level.startExp;
  const ratio = level.gain > 0 ? Math.min(1, Math.max(0, gainedInLevel / level.gain)) : 1;
  return {
    level,
    gainedInLevel,
    neededInLevel: level.gain,
    ratio,
    remaining: level.endExp - value,
    ascended: false,
    remainingToFinal: FINAL_EXP - value,
  };
}

/**
 * 判断经验从 fromExp 增长到 toExp 时，应播放的升级反馈。
 * 返回本次跨过的最后一个境界的进入动画档位（跨越多级时以最高档为准）。
 */
export interface PromotionResult {
  fromLevel: RealmLevel;
  toLevel: RealmLevel;
  fromIndex: number;
  toIndex: number;
  /** 跨越的境界数量 */
  crossed: number;
  /** 应播放的动画档位，未升级为 'none' */
  kind: BreakthroughKind;
  /** 本次是否首次抵达体系终点 */
  ascendedNow: boolean;
  /** 途中依次经过的境界（用于连续突破展示） */
  passed: RealmLevel[];
  /** 本次是否踏入斗尊九转 */
  zhuanStarted: boolean;
}

const KIND_RANK: Record<BreakthroughKind, number> = {
  none: 0,
  level: 1,
  stage: 2,
  major: 3,
  final: 4,
};

export function detectPromotion(fromExp: number, toExp: number): PromotionResult {
  const from = normalizeExp(fromExp);
  const to = normalizeExp(toExp);
  const fromIndex = levelIndexForExp(from);
  const toIndex = levelIndexForExp(to);
  const passed = toIndex > fromIndex ? REALMS.slice(fromIndex + 1, toIndex + 1) : [];

  let kind: BreakthroughKind = 'none';
  for (const level of passed) {
    if (KIND_RANK[level.breakthroughIn] > KIND_RANK[kind]) kind = level.breakthroughIn;
  }

  const toLevel = REALMS[toIndex]!;
  const ascendedNow = from < FINAL_EXP && to >= FINAL_EXP;
  if (ascendedNow) kind = 'final';

  return {
    fromLevel: REALMS[fromIndex]!,
    toLevel,
    fromIndex,
    toIndex,
    crossed: Math.max(0, toIndex - fromIndex),
    kind,
    ascendedNow,
    passed,
    zhuanStarted: passed.some((level) => level.stage === '九转巅峰' && level.name === '一转'),
  };
}

/** 境界的完整展示名，例如「斗尊 · 九转巅峰 · 三转」 */
export function formatRealmPath(level: RealmLevel): string {
  return [level.major, level.stage, level.name, level.detail].filter(Boolean).join(' · ');
}

/** 境界的简短展示名，例如「三转」或「九星 · 九转成圣」 */
export function formatRealmShort(level: RealmLevel): string {
  return [level.name, level.detail].filter(Boolean).join(' · ');
}
