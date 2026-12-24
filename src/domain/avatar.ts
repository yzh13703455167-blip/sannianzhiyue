/**
 * 境界 → 修炼人物形象。
 *
 * 《斗破苍穹》体系：斗之气凝旋，逐星攀升，
 * 103 个小境界对应用户进阶图中的 13 种完整形象。
 *
 * 纯数据映射，不含任何渲染逻辑，便于测试。
 */

import { LAST_LEVEL_INDEX, type RealmLevel } from '../data/realms';
import { ACTIONS, type ActionType } from './records';

/** 用户境界进阶图中的十三种原图形象。 */
export type RealmArtwork =
  | 'dou-zhi-qi'
  | 'dou-zhe'
  | 'dou-shi'
  | 'da-dou-shi'
  | 'dou-ling'
  | 'dou-wang'
  | 'dou-huang'
  | 'dou-zong'
  | 'dou-zun'
  | 'jiu-zhuan'
  | 'ban-sheng'
  | 'dou-sheng'
  | 'dou-di';

export type PipStyle = 'breath' | 'star' | 'gold';

export type AvatarOutfit = 'plain' | 'wrap' | 'gauze' | 'plate' | 'mantle' | 'king' | 'emperor' | 'cloud' | 'astral' | 'saint' | 'flame';

/** 阶段专属异象：让不同境界在画面上能一眼区分 */
export type AvatarMotif =
  | 'none'
  /** 斗者：绕身而上的斗气旋 */
  | 'vortex'
  /** 斗师：贴身斗气纱衣 */
  | 'gauze'
  /** 大斗师：斗气化铠 */
  | 'armor'
  /** 斗灵：斗气凝物 */
  | 'construct'
  /** 斗王 / 斗皇：斗气化翼 */
  | 'wings'
  /** 斗宗：踏空而行 */
  | 'step'
  /** 斗尊：背后空间轮纹（动画意象的矢量转译） */
  | 'wheel'
  /** 半圣：缺一道口的圣环（缺口越大，说明离斗圣越远） */
  | 'halfsaint'
  /** 斗圣：完整圣环（界面化意象） */
  | 'saint'
  /** 斗帝：环绕周身的异火 */
  | 'flame';

export interface AvatarVisual {
  /** 原图形象；九转与半圣按阶段区分，不修改境界或存档数据。 */
  artwork: RealmArtwork;
  /** 同一人物底图上的衣装处理与配件，不依赖颜色区分境界 */
  outfit: AvatarOutfit;
  /** 大境界层级 0=斗之气 1=斗者/斗师 2=大斗师/斗灵 3=斗王/斗皇 4=斗宗/斗尊 5=斗圣/斗帝 */
  tier: 0 | 1 | 2 | 3 | 4 | 5;
  /** 人物脚下的小印记数量（段数 / 星数） */
  pips: number;
  /** 印记造型 */
  pipStyle: PipStyle;
  /** 整体能量强度 0..1 */
  power: number;
  /** 阶段专属异象 */
  motif: AvatarMotif;
  /** wings: 1 / 2 为双翼凝实程度；halfsaint 为圣环缺口角度；其余为异象强度 */
  motifStrength: number;
}

const CN_NUM: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
};

/** 取境界名里第一个中文数字，「三星」→ 3、「九转」→ 9 */
export function cnNumberIn(name: string): number {
  for (const ch of name) {
    const value = CN_NUM[ch];
    if (value !== undefined) return value;
  }
  return 0;
}

/** 该境界要显示几枚印记、用哪种造型 */
export function pipsFor(level: RealmLevel): { count: number; style: PipStyle } {
  if (level.major === '斗之气') {
    return { count: Math.max(1, Math.min(9, cnNumberIn(level.name))), style: 'breath' };
  }
  if (level.major === '斗帝') {
    return { count: 0, style: 'gold' };
  }
  return { count: Math.max(1, Math.min(9, cnNumberIn(level.name))), style: 'star' };
}

const TIER_OF_MAJOR: Record<string, 0 | 1 | 2 | 3 | 4 | 5> = {
  斗之气: 0,
  斗者: 1,
  斗师: 1,
  大斗师: 2,
  斗灵: 2,
  斗王: 3,
  斗皇: 3,
  斗宗: 4,
  斗尊: 4,
  斗圣: 5,
  斗帝: 5,
};

const ARTWORK_OF_MAJOR: Record<string, RealmArtwork> = {
  斗之气: 'dou-zhi-qi',
  斗者: 'dou-zhe',
  斗师: 'dou-shi',
  大斗师: 'da-dou-shi',
  斗灵: 'dou-ling',
  斗王: 'dou-wang',
  斗皇: 'dou-huang',
  斗宗: 'dou-zong',
  斗尊: 'dou-zun',
  斗圣: 'dou-sheng',
  斗帝: 'dou-di',
};

function artworkFor(level: RealmLevel): RealmArtwork {
  if (level.major === '斗尊' && level.stage === '九转巅峰') return 'jiu-zhuan';
  if (level.major === '斗圣' && level.stage === '半圣') return 'ban-sheng';
  // 原图倒数第二张金色形象误标为半圣，按用户纠正作为斗圣使用。
  return ARTWORK_OF_MAJOR[level.major] ?? 'dou-zhi-qi';
}

/** 该境界属于哪种「异象」 */
export function motifFor(level: RealmLevel): { motif: AvatarMotif; motifStrength: number } {
  switch (level.major) {
    case '斗者':
      return { motif: 'vortex', motifStrength: 2 };
    case '斗师':
      return { motif: 'gauze', motifStrength: 1 };
    case '大斗师':
      return { motif: 'armor', motifStrength: 1 };
    case '斗灵':
      return { motif: 'construct', motifStrength: 3 };
    case '斗王':
      return { motif: 'wings', motifStrength: 1 };
    case '斗皇':
      return { motif: 'wings', motifStrength: 2 };
    case '斗宗':
      return { motif: 'step', motifStrength: 1 };
    case '斗尊':
      return { motif: 'wheel', motifStrength: level.stage ? 3 : 2 };
    case '斗圣':
      if (level.stage === '半圣') {
        // 初级缺口 90°、中级 60°、高级 30°
        return {
          motif: 'halfsaint',
          motifStrength: level.name === '初级' ? 90 : level.name === '中级' ? 60 : 30,
        };
      }
      return { motif: 'saint', motifStrength: 2 };
    case '斗帝':
      return { motif: 'flame', motifStrength: 9 };
    default:
      return { motif: 'none', motifStrength: 0 };
  }
}

export function avatarFor(level: RealmLevel): AvatarVisual {
  const tier = TIER_OF_MAJOR[level.major] ?? 0;
  const power = LAST_LEVEL_INDEX > 0 ? Math.min(1, level.index / LAST_LEVEL_INDEX) : 0;
  const { count, style } = pipsFor(level);

  const outfits: Record<string, AvatarOutfit> = {
    斗之气: 'plain', 斗者: 'wrap', 斗师: 'gauze', 大斗师: 'plate', 斗灵: 'mantle',
    斗王: 'king', 斗皇: 'emperor', 斗宗: 'cloud', 斗尊: 'astral', 斗圣: 'saint', 斗帝: 'flame',
  };

  return {
    artwork: artworkFor(level),
    outfit: outfits[level.major] ?? 'plain',
    tier,
    pips: count,
    pipStyle: style,
    power,
    ...motifFor(level),
  };
}

/** 破而后立的总时长，按突破档位递增 */
export function breakDurationFor(kind: 'level' | 'stage' | 'major' | 'final'): number {
  switch (kind) {
    case 'final':
      return 5200;
    case 'major':
      return 3800;
    case 'stage':
      return 3200;
    case 'level':
    default:
      return 2400;
  }
}

/**
 * 动作动画时长。
 * 「十词」级别的操作给足 5 秒，让人放松地看光点被吸收；
 * 「一词」操作 1.5 秒，保持轻快。
 */
export function animDurationForWords(words: number): number {
  return words >= 10 ? 5000 : 1500;
}

/** 体修动作固定 1.5 秒：一组动作很快，不需要等 5 秒 */
export const BODY_ACTION_ANIM_MS = 1500;

/** 按动作类型选择动画时长 */
export function animDurationForAction(type: ActionType, words: number): number {
  return ACTIONS[type].board === 'body' ? BODY_ACTION_ANIM_MS : animDurationForWords(words);
}
