import { REALMS, type RealmLevel } from './realms';
import { storiesForMajor, storyForLevel } from './realmStories';

export interface RealmArc { stage: string; place: string; line: string; events: string[] }
export interface GalleryStage {
  id: string; title: string; major: string; tier: number; subtitle: string;
  startIndex: number; intro: string; xiaoYan: RealmArc;
}

/** 境界设定与剧情分开维护；剧情全部从用户修订后的星级区间派生。 */
const STAGES = [
  {
    "id": "dou-zhi-qi",
    "title": "斗之气",
    "major": "斗之气",
    "tier": 0,
    "subtitle": "一段 → 九段",
    "intro": "修炼的起点，共分一至九段，没有十段。天地灵气入体，先养筋骨、再扩经脉，这一境有斗气却无法直接用来作战。九段圆满时可尝试把斗之气凝成气旋：成则踏入斗者（第一境），败则跌回八段。"
  },
  {
    "id": "dou-zhe",
    "title": "斗者",
    "major": "斗者",
    "tier": 1,
    "subtitle": "一星 → 九星",
    "intro": "斗之气凝成气旋之后的第一个境界，共九星。能内视己身、聚气成旋，斗气可以附着拳脚与兵刃。斗气由气态转为液态之后，便可冲击斗师。"
  },
  {
    "id": "dou-shi",
    "title": "斗师",
    "major": "斗师",
    "tier": 1,
    "subtitle": "一星 → 九星",
    "intro": "斗气可凝成纱衣护体，也能外放伤人；聚气化液，斗气开始脱离肉身。在加玛帝国，一名斗师已足以在城中立足。"
  },
  {
    "id": "da-dou-shi",
    "title": "大斗师",
    "major": "大斗师",
    "tier": 2,
    "subtitle": "一星 → 九星",
    "intro": "斗气化铠，聚气化固，能隔绝大部分物理攻击。到了这一境，已算帝国各方势力真正拉拢的骨干。"
  },
  {
    "id": "dou-ling",
    "title": "斗灵",
    "major": "斗灵",
    "tier": 2,
    "subtitle": "一星 → 九星",
    "intro": "斗气凝物，凭空聚出兵器与实体。在加玛帝国，斗灵已是真正的强者，可坐镇一方、被奉为上宾。"
  },
  {
    "id": "dou-wang",
    "title": "斗王",
    "major": "斗王",
    "tier": 3,
    "subtitle": "一星 → 九星",
    "intro": "斗气化翼，可以御空飞行，并能调动外界少量能量。到了斗王，才算真正踏进强者之列——天上地下，从此不再受地形所限。"
  },
  {
    "id": "dou-huang",
    "title": "斗皇",
    "major": "斗皇",
    "tier": 3,
    "subtitle": "一星 → 九星",
    "intro": "斗气化翼收放自如，可长距离御空、短暂停留虚空；能大量调动同属性能量。魔兽修到这一境，便可化为人形。"
  },
  {
    "id": "dou-zong",
    "title": "斗宗",
    "major": "斗宗",
    "tier": 4,
    "subtitle": "一星 → 九星",
    "intro": "不再借斗气化翼，直接踏空而行；可调动天地能量、施展空间锁，一念之间封锁一方空间。斗宗之战，已不是寻常强者能插手的。"
  },
  {
    "id": "dou-zun",
    "title": "斗尊",
    "major": "斗尊",
    "tier": 4,
    "subtitle": "一星 → 九星 · 一至九转",
    "intro": "掌握空间之力：撕碎空间、开辟空间通道、空间绞杀与空间虫洞，斗气可固化为晶。斗尊之上还有九转——斗气反复压缩凝练，一转为一次，九转圆满即为「九转斗尊巅峰」。"
  },
  {
    "id": "dou-sheng",
    "title": "斗圣",
    "major": "斗圣",
    "tier": 5,
    "subtitle": "一星 → 九星",
    "intro": "举手投足山崩地裂、空间破碎，能从虚无空间开辟一方小世界。六星可空间挪位，九星引动天地能量潮汐——斗气大陆的顶尖存在。"
  },
  {
    "id": "dou-di",
    "title": "斗帝",
    "major": "斗帝",
    "tier": 5,
    "subtitle": "斗气之巅",
    "intro": "斗气修炼的终点，无星无品。需本源帝气方能突破，成帝者血脉变异、福泽后人。斗帝一成，天地能量尽在掌中。"
  }
];

export const GALLERY_STAGES: GalleryStage[] = STAGES.map(stage => {
  const entries = storiesForMajor(stage.major);
  const first = entries[0]!;
  return { ...stage, startIndex: REALMS.find(level => level.major === stage.major)!.index,
    xiaoYan: { stage: first.title, place: first.place, line: first.title, events: entries.map(story => story.summary) } };
});
export function unlockedCount(levelIndex: number): number {
  return GALLERY_STAGES.filter(stage => levelIndex >= stage.startIndex).length;
}
export function stageForLevel(level: RealmLevel): GalleryStage {
  return GALLERY_STAGES.find(stage => stage.major === level.major) ?? GALLERY_STAGES[0]!;
}
export interface LevelNote { line: string; place: string; stage: string; events: string[] }
/** 兼容旧调用，但不再用旧小记回落到错误的大境界经历。 */
export function arcForLevel(level: RealmLevel): RealmArc {
  const story = storyForLevel(level);
  if (!story) return { stage: '', place: '', line: '', events: [] };
  return { stage: story.title, place: story.place, line: story.title, events: [story.summary] };
}
export const LEVEL_NOTES: Record<string, LevelNote> = Object.fromEntries(REALMS.filter(level => storyForLevel(level)).map(level => [
  level.major + '|' + level.name, arcForLevel(level),
]));
export function levelNotesFor(major: string): Array<{ name: string; note: LevelNote }> {
  return REALMS.filter(level => level.major === major && storyForLevel(level)).map(level => ({ name: level.name, note: LEVEL_NOTES[level.major + '|' + level.name]! }));
}
