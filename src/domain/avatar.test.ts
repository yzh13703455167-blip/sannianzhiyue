import { describe, expect, it } from 'vitest';
import { REALMS } from '../data/realms';
import { animDurationForWords, avatarFor, breakDurationFor, cnNumberIn, motifFor, pipsFor, type RealmArtwork } from './avatar';

const byName = (name: string, major?: string) => {
  const found = REALMS.find((r) => r.name === name && (major === undefined || r.major === major));
  if (!found) throw new Error(`未找到 ${name}`);
  return found;
};

describe('用户进阶图的十三种原图形象', () => {
  it('按修炼顺序覆盖全部103级，同组小境界共用原图且无遗漏', () => {
    const groups: readonly [RealmArtwork, number][] = [
      ['dou-zhi-qi', 9], ['dou-zhe', 9], ['dou-shi', 9], ['da-dou-shi', 9],
      ['dou-ling', 9], ['dou-wang', 9], ['dou-huang', 9], ['dou-zong', 9],
      ['dou-zun', 9], ['jiu-zhuan', 9], ['ban-sheng', 3], ['dou-sheng', 9], ['dou-di', 1],
    ];
    const expected = groups.flatMap(([artwork, count]) => Array.from({ length: count }, () => artwork));
    const actual = REALMS.map(level => avatarFor(level).artwork);

    expect(REALMS).toHaveLength(103);
    expect(actual).toEqual(expected);
    expect(new Set(actual).size).toBe(13);
  });

  it('九转独立，半圣初中高共用蓝白图，误标半圣的金色图属于斗圣，末级为斗帝', () => {
    const artworkAt = (index: number) => avatarFor(REALMS[index]!).artwork;
    expect(artworkAt(80)).toBe('dou-zun');
    expect(REALMS.slice(81, 90).map(level => level.stage)).toEqual(Array(9).fill('九转巅峰'));
    expect(REALMS.slice(81, 90).map(level => avatarFor(level).artwork)).toEqual(Array(9).fill('jiu-zhuan'));

    const halfSaint = REALMS.slice(90, 93);
    expect(halfSaint.map(level => level.name)).toEqual(['初级', '中级', '高级']);
    expect(halfSaint.map(level => avatarFor(level).artwork)).toEqual(Array(3).fill('ban-sheng'));
    const saint = REALMS.slice(93, 102);
    expect(saint.every(level => level.major === '斗圣' && level.stage === '')).toBe(true);
    expect(saint.map(level => avatarFor(level).artwork)).toEqual(Array(9).fill('dou-sheng'));
    expect(artworkAt(102)).toBe('dou-di');
    expect(REALMS[102]!.isFinal).toBe(true);
  });
});

describe('境界名里的数字', () => {
  it('能认出中文数字', () => {
    expect(cnNumberIn('一段')).toBe(1);
    expect(cnNumberIn('九段')).toBe(9);
    expect(cnNumberIn('五星')).toBe(5);
    expect(cnNumberIn('三转')).toBe(3);
    expect(cnNumberIn('斗帝')).toBe(0);
  });
});

describe('印记数量与造型跟随境界', () => {
  it('斗之气：一到九段 = 脚下的一到九缕气息', () => {
    for (let i = 0; i < 9; i += 1) {
      const level = REALMS[i]!;
      expect(pipsFor(level)).toEqual({ count: i + 1, style: 'breath' });
    }
  });

  it('斗者到斗尊：几星就是几颗星', () => {
    expect(pipsFor(byName('一星', '斗者'))).toEqual({ count: 1, style: 'star' });
    expect(pipsFor(byName('九星', '斗者'))).toEqual({ count: 9, style: 'star' });
    expect(pipsFor(byName('四星', '斗皇'))).toEqual({ count: 4, style: 'star' });
    expect(pipsFor(byName('七星', '斗圣'))).toEqual({ count: 7, style: 'star' });
  });

  it('九转按转数显示星印', () => {
    expect(pipsFor(byName('三转', '斗尊'))).toEqual({ count: 3, style: 'star' });
    expect(pipsFor(byName('九转', '斗尊'))).toEqual({ count: 9, style: 'star' });
  });

  it('斗帝不再画印记', () => {
    expect(pipsFor(byName('斗帝')).count).toBe(0);
  });
});

describe('异象随大境界变化', () => {
  it('斗之气没有异象，斗者凝旋、斗师成纱衣', () => {
    expect(motifFor(byName('五段', '斗之气')).motif).toBe('none');
    expect(motifFor(byName('一星', '斗者')).motif).toBe('vortex');
    expect(motifFor(byName('一星', '斗师')).motif).toBe('gauze');
  });

  it('大斗师化铠，斗灵凝物', () => {
    expect(motifFor(byName('一星', '大斗师'))).toEqual({ motif: 'armor', motifStrength: 1 });
    expect(motifFor(byName('一星', '斗灵'))).toEqual({ motif: 'construct', motifStrength: 3 });
  });

  it('斗王与斗皇都有双翼，以凝实程度区分', () => {
    expect(motifFor(byName('一星', '斗王'))).toEqual({ motif: 'wings', motifStrength: 1 });
    expect(motifFor(byName('一星', '斗皇'))).toEqual({ motif: 'wings', motifStrength: 2 });
  });

  it('斗宗踏空，斗尊背轮，九转增加外轮', () => {
    expect(motifFor(byName('一星', '斗宗')).motif).toBe('step');
    expect(motifFor(byName('一星', '斗尊')).motif).toBe('wheel');
    expect(motifFor(byName('一转', '斗尊')).motifStrength).toBeGreaterThan(
      motifFor(byName('一星', '斗尊')).motifStrength,
    );
  });

  it('斗圣是完整圣环，斗帝是异火意象', () => {
    expect(motifFor(byName('一星', '斗圣')).motif).toBe('saint');
    expect(motifFor(byName('斗帝')).motif).toBe('flame');
  });

  it('半圣（斗圣·stage=半圣）是缺口的圣环：缺口 90° / 60° / 30° 对应初/中/高级', () => {
    const banSheng = REALMS.filter((l) => l.stage === '半圣');
    expect(banSheng.map((l) => l.major)).toEqual(['斗圣', '斗圣', '斗圣']);
    expect(banSheng.map((l) => l.name)).toEqual(['初级', '中级', '高级']);
    expect(banSheng.map((l) => motifFor(l))).toEqual([
      { motif: 'halfsaint', motifStrength: 90 },
      { motif: 'halfsaint', motifStrength: 60 },
      { motif: 'halfsaint', motifStrength: 30 },
    ]);
  });
});

describe('整体形象随境界成长', () => {
  it('每个大境界都有独立的衣装轮廓，避免仅靠换色', () => {
    const firstLevels = REALMS.filter((level, i) => i === 0 || level.major !== REALMS[i - 1]!.major);
    expect(new Set(firstLevels.map(level => avatarFor(level).outfit)).size).toBe(firstLevels.length);
  });

  it('同一个人物从斗之气成长到斗帝，境界只决定异象', () => {
    expect(avatarFor(REALMS[0]!).tier).toBe(0);
    expect(avatarFor(REALMS[0]!).motif).toBe('none');
    expect(avatarFor(byName('一星', '斗王')).tier).toBe(3);
    expect(avatarFor(byName('一星', '斗尊')).tier).toBe(4);
    expect(avatarFor(byName('斗帝')).tier).toBe(5);
  });

  it('能量强度单调不减', () => {
    let prev = -1;
    for (const level of REALMS) {
      const p = avatarFor(level).power;
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
    expect(prev).toBeCloseTo(1, 5);
  });

  it('每一个境界都能算出合法形象，不会抛错', () => {
    for (const level of REALMS) {
      const v = avatarFor(level);
      expect(v.pips).toBeGreaterThanOrEqual(0);
      expect(v.pips).toBeLessThanOrEqual(9);
      expect(v.tier).toBeGreaterThanOrEqual(0);
      expect(v.tier).toBeLessThanOrEqual(5);
      expect(v.motifStrength).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('动画时长', () => {
  it('十词 5 秒、一词 1.5 秒', () => {
    expect(animDurationForWords(10)).toBe(5000);
    expect(animDurationForWords(50)).toBe(5000);
    expect(animDurationForWords(1)).toBe(1500);
  });

  it('突破时长随档位递增', () => {
    const order = ['level', 'stage', 'major', 'final'] as const;
    const values = order.map(breakDurationFor);
    for (let i = 1; i < values.length; i += 1) {
      expect(values[i]!).toBeGreaterThanOrEqual(values[i - 1]!);
    }
    expect(breakDurationFor('final')).toBeGreaterThan(breakDurationFor('level'));
  });
});
