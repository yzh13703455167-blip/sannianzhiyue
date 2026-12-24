/**
 * 境界与经验曲线（稳定的境界 ID，按形状参数求出整数 EXP 门槛）。
 *
 * 体系：《斗破苍穹》斗气修炼等级 ——
 * 斗之气（一至九段）→ 斗者（第一境）/ 斗师 / 大斗师 / 斗灵 / 斗王 / 斗皇 / 斗宗 / 斗尊（各九星）
 * → 斗尊巅峰·一至九转 → 斗圣·半圣（初/中/高级）→ 斗圣（九星）→ 斗帝（第十境）。
 *
 * 这里只记录「每个小境界突破所需经验（gain）」，累计门槛由顺序累加得出，
 * 并通过 realms.test.ts 断言关键累计值，任何录入错误都会在测试中暴露。
 *
 * 层级：大境界（major） → 阶段（stage，斗尊九转用） → 小境界（name） → 细分（detail）
 */

/** 进入某个境界时应播放的动画档位 */
export type BreakthroughKind = "none" | "level" | "stage" | "major" | "final";

export interface RealmDef {
  /** 稳定 id，用于存档兼容 */
  id: string;
  /** 大境界 */
  major: string;
  /** 阶段（目前只有斗尊巅峰的「九转」会用到，其余为空串） */
  stage: string;
  /** 小境界名 */
  name: string;
  /** 细分标签 */
  detail?: string;
  /** 从本境界突破到下一境界所需经验 */
  gain: number;
  /** 是否为整个修炼体系的终点境界 */
  isFinal?: boolean;
}

/** 中文数字（1..99），用于「第 N 星」「九转」等 */
const CN_DIGITS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

export function chineseNumber(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 99)
    throw new Error(`中文数字仅支持 0..99，收到 ${n}`);
  if (n < 10) return CN_DIGITS[n]!;
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  const head = tens === 1 ? "十" : `${CN_DIGITS[tens]}十`;
  return ones === 0 ? head : `${head}${CN_DIGITS[ones]}`;
}

/** 每个大境界的星数（斗之气为段数） */
export const STARS_PER_REALM = 9;
/** 斗尊巅峰的转数 */
export const ZHUAN_TOTAL = 9;

const STAR_NAMES: string[] = Array.from(
  { length: STARS_PER_REALM },
  (_, i) => `${chineseNumber(i + 1)}星`,
);
const DUAN_NAMES: string[] = Array.from(
  { length: STARS_PER_REALM },
  (_, i) => `${chineseNumber(i + 1)}段`,
);
const ZHUAN_NAMES: string[] = Array.from(
  { length: ZHUAN_TOTAL },
  (_, i) => `${chineseNumber(i + 1)}转`,
);

/* 终点经验由境界表最后一级推导，见文件末尾的 FINAL_EXP。 */

interface Block {
  major: string;
  stage: string;
  names: string[];
  /** 该大境界最后一级的细分标签 */
  lastDetail?: string;
  /** 是否为体系终点（斗帝） */
  isFinal?: boolean;
}

const BLOCKS: Block[] = [
  { major: "斗之气", stage: "", names: DUAN_NAMES },
  { major: "斗者", stage: "", names: STAR_NAMES },
  { major: "斗师", stage: "", names: STAR_NAMES },
  { major: "大斗师", stage: "", names: STAR_NAMES },
  { major: "斗灵", stage: "", names: STAR_NAMES },
  { major: "斗王", stage: "", names: STAR_NAMES },
  { major: "斗皇", stage: "", names: STAR_NAMES },
  { major: "斗宗", stage: "", names: STAR_NAMES },
  { major: "斗尊", stage: "", names: STAR_NAMES },
  {
    major: "斗尊",
    stage: "九转巅峰",
    names: ZHUAN_NAMES,
    lastDetail: "九转成圣",
  },
  { major: "斗圣", stage: "半圣", names: ["初级", "中级", "高级"] },
  { major: "斗圣", stage: "", names: STAR_NAMES },
  {
    major: "斗帝",
    stage: "",
    names: ["斗帝"],
    lastDetail: "万火归心",
    isFinal: true,
  },
];

/**
 * 目标：从零到斗帝需要 7300 小时。
 * 1 分钟 = 10 EXP，所以终点经验 = 7300 × 60 × 10。
 */
const EXP_PER_MINUTE = 10;
export const TARGET_FINAL_EXP = 7300 * 60 * EXP_PER_MINUTE; // 4,380,000

type Row = [
  major: string,
  stage: string,
  name: string,
  gain: number,
  detail?: string,
  isFinal?: boolean,
];

const ROWS: Row[] = [];
for (const block of BLOCKS) {
  const { major, stage, names, lastDetail, isFinal } = block;
  names.forEach((name, i) => {
    ROWS.push([
      major,
      stage,
      name,
      0,
      i === names.length - 1 ? lastDetail : undefined,
      isFinal,
    ]);
  });
}

/** 前期短反馈、同阶加速增长，跨境的陡增落在「突破到下一境」所需经验上。 */
const FIRST_GAINS = [100, 150, 161, 175, 192, 212, 235, 261, 290];
function boundaryMultiplier(index: number): number {
  const row = ROWS[index],
    next = ROWS[index + 1];
  if (!row || !next) return 1;
  if (row[0] === "斗尊" && row[1] === "" && next[1] === "九转巅峰") return 1.12;
  if (row[0] === "斗圣" && row[1] === "半圣" && next[1] === "") return 1.35;
  if (row[0] === next[0]) return 1;
  return (
    (
      {
        斗之气: 1.14,
        斗者: 1.18,
        斗师: 1.22,
        大斗师: 1.25,
        斗灵: 1.3,
        斗王: 1.65,
        斗皇: 1.8,
        斗宗: 1.95,
        斗尊: 2.8,
        斗圣: 2.4,
      } as Record<string, number>
    )[row[0]] ?? 1
  );
}
function curve(rate: number): number[] {
  const gains: number[] = [];
  for (let i = 0; i < ROWS.length - 1; i++) {
    const value =
      i < FIRST_GAINS.length
        ? FIRST_GAINS[i]!
        : gains[i - 1]! * Math.exp(rate + i * 0.00012);
    gains.push(value * boundaryMultiplier(i));
  }
  return gains;
}
// 只求形状参数，不缩放前两级；25分钟恰好到三段，总量严格保持7300小时。
let low = 0,
  high = 0.2;
for (let n = 0; n < 100; n++) {
  const rate = (low + high) / 2;
  if (curve(rate).reduce((sum, value) => sum + value, 0) > TARGET_FINAL_EXP)
    high = rate;
  else low = rate;
}
const gains = curve((low + high) / 2).map(Math.round);
gains[gains.length - 1]! +=
  TARGET_FINAL_EXP - gains.reduce((sum, value) => sum + value, 0);
for (let i = 0; i < gains.length; i++) ROWS[i]![3] = gains[i]!;
// 斗帝为终点，7300小时即抵达，不再另设一段「斗帝圆满」耗时。
ROWS[ROWS.length - 1]![3] = 0;

export interface RealmLevel extends RealmDef {
  /** 0 基序号，越小境界越低 */
  index: number;
  /** 进入本境界时的累计经验（含） */
  startExp: number;
  /** 突破本境界所需的累计经验（含），等于下一境界的 startExp */
  endExp: number;
  /** 进入本境界时应播放的动画档位 */
  breakthroughIn: BreakthroughKind;
}

/** 完整境界表（按修炼顺序排列，共 103 级） */
export const REALMS: RealmLevel[] = (() => {
  let acc = 0;
  const list: RealmLevel[] = ROWS.map((row, index) => {
    const [major, stage, name, gain, detail, isFinal] = row;
    const startExp = acc;
    const endExp = acc + gain;
    acc = endExp;
    const final = isFinal === true;
    return {
      id: final
        ? "dou-di"
        : major === "斗尊" && stage
          ? `zhuan-${index}`
          : `realm-${index}`,
      index,
      major,
      stage,
      name,
      detail,
      gain,
      startExp,
      endExp,
      isFinal: final,
      breakthroughIn: "none" as BreakthroughKind,
    };
  });

  list.forEach((level, i) => {
    if (i === 0) {
      level.breakthroughIn = "none";
      return;
    }
    const prev = list[i - 1]!;
    if (level.major !== prev.major) level.breakthroughIn = "major";
    else if (level.stage !== prev.stage) level.breakthroughIn = "stage";
    else level.breakthroughIn = "level";
  });

  return list;
})();

/** 大境界顺序（用于展示） */
export const MAJOR_ORDER: string[] = [
  "斗之气",
  "斗者",
  "斗师",
  "大斗师",
  "斗灵",
  "斗王",
  "斗皇",
  "斗宗",
  "斗尊",
  "斗圣",
  "斗帝",
];

/** 九转环节的起止境界 */
export const ZHUAN_LEVELS = REALMS.filter((r) => r.stage === "九转巅峰");
export const ZHUAN_START_EXP = ZHUAN_LEVELS[0]!.startExp;
export const ZHUAN_END_EXP = ZHUAN_LEVELS[ZHUAN_LEVELS.length - 1]!.endExp;

export const LAST_LEVEL_INDEX = REALMS.length - 1;

/**
 * 整个修炼体系的终点累计经验。
 * 由境界表最后一级推导，不再写死 —— 调整任何一段经验，终点自动跟着变。
 */
export const FINAL_EXP = REALMS[LAST_LEVEL_INDEX]!.endExp;
