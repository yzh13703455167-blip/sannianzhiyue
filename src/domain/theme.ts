export interface RealmTheme {
  /** 主灵气色 */
  aura: string;
  /** 淡色（用于渐变、边框） */
  auraSoft: string;
  /** 光晕色（含透明度） */
  glow: string;
}

/**
 * 每个大境界一种斗气色：从凡体的灰蓝，一路烧到斗帝的赤金。
 * 低阶偏冷（斗之气 / 斗者 / 斗师），中段转紫（大斗师 / 斗灵），
 * 斗王起转暖（金橙、橙红），斗宗回流天青，斗尊再转紫，斗圣斗帝落到金红。
 */
const THEMES: Record<string, RealmTheme> = {
  斗之气: { aura: '#7f9bbd', auraSoft: 'rgba(127,155,189,0.22)', glow: 'rgba(127,155,189,0.5)' },
  斗者: { aura: '#4fd1b8', auraSoft: 'rgba(79,209,184,0.22)', glow: 'rgba(79,209,184,0.55)' },
  斗师: { aura: '#4a9bff', auraSoft: 'rgba(74,155,255,0.22)', glow: 'rgba(74,155,255,0.55)' },
  大斗师: { aura: '#6b7cff', auraSoft: 'rgba(107,124,255,0.22)', glow: 'rgba(107,124,255,0.55)' },
  斗灵: { aura: '#9b6bff', auraSoft: 'rgba(155,107,255,0.22)', glow: 'rgba(155,107,255,0.55)' },
  斗王: { aura: '#f2a63c', auraSoft: 'rgba(242,166,60,0.22)', glow: 'rgba(242,166,60,0.58)' },
  斗皇: { aura: '#ff7a45', auraSoft: 'rgba(255,122,69,0.22)', glow: 'rgba(255,122,69,0.58)' },
  斗宗: { aura: '#35c2ff', auraSoft: 'rgba(53,194,255,0.22)', glow: 'rgba(53,194,255,0.58)' },
  斗尊: { aura: '#b06bff', auraSoft: 'rgba(176,107,255,0.22)', glow: 'rgba(176,107,255,0.6)' },
  斗圣: { aura: '#ffd479', auraSoft: 'rgba(255,212,121,0.22)', glow: 'rgba(255,212,121,0.6)' },
  斗帝: { aura: '#ff4b2b', auraSoft: 'rgba(255,75,43,0.24)', glow: 'rgba(255,75,43,0.65)' },
};

const FALLBACK: RealmTheme = THEMES['斗之气']!;

export function themeForMajor(major: string): RealmTheme {
  return THEMES[major] ?? FALLBACK;
}

/** 半圣自成一色（银白），即使它现在归在斗圣境里 */
const HALF_SAINT: RealmTheme = {
  aura: '#e6ebea',
  auraSoft: 'rgba(230,235,234,0.2)',
  glow: 'rgba(230,235,234,0.45)',
};

export function themeForLevel(level: { major: string; stage?: string }): RealmTheme {
  if (level.stage === '半圣') return HALF_SAINT;
  return themeForMajor(level.major);
}
