import { debugRecordsForExp } from "./debugMode";
/**
 * 测试版专用工具：把累计经验快速推进到指定门槛，用于逐段检查境界与终极突破。
 *
 * 关键设计：**不发明新的记录类型**。
 * 快进时按 100 EXP（学习十词）与 30 EXP（复习十词）两种标准记录拆解缺口，
 * 因此产生的存档与手动点击出来的完全等价 —— 经验规则、导入校验、统计数据全部照常成立。
 */

import { FINAL_EXP, REALMS } from "../data/realms";
import { expFor, type ActionType, type TrainRecord } from "./records";

const LEARN_EXP = expFor("learn", 10); // 100
const REVIEW_EXP = expFor("review", 10); // 30
/** 大额快进用的整块：一条「学习 10000 词」= 100,000 EXP，避免写出几万条记录 */
const BIG_WORDS = 10_000;
const BIG_EXP = expFor("learn", BIG_WORDS);
/** 快进记录按天铺开时每天放多少条，让统计页看起来和真实使用一致 */
const PER_DAY = 10;

export interface ExpBreakdown {
  learn: number;
  review: number;
}

/**
 * 把经验缺口拆成 a 条学习记录 + b 条复习记录（100a + 30b = expGain）。
 * 无解时返回 null —— 10 / 20 / 40 / 50 / 70 / 80 / 110 / 140 / 170 这些量拼不出来，
 * 但 200 以上的 10 的倍数一定可以。
 */
export function decomposeExp(expGain: number): ExpBreakdown | null {
  if (!Number.isInteger(expGain) || expGain < 0) return null;
  if (expGain === 0) return { learn: 0, review: 0 };
  if (expGain % 10 !== 0) return null;

  // 100a ≡ 10a (mod 30)，满足 (E - 100a) % 30 === 0 的 a 以 3 为周期出现，
  // 所以从 floor(E/100) 往下最多试 3 次即可判定。
  const maxA = Math.floor(expGain / LEARN_EXP);
  for (let a = maxA; a >= Math.max(0, maxA - 2); a -= 1) {
    const rest = expGain - a * LEARN_EXP;
    if (rest >= 0 && rest % REVIEW_EXP === 0)
      return { learn: a, review: rest / REVIEW_EXP };
  }
  return null;
}

let seq = 0;
function makeRecord(
  type: ActionType,
  timestamp: number,
  words = 10,
): TrainRecord {
  seq += 1;
  const d = new Date(timestamp);
  const pad = (n: number) => `${n}`.padStart(2, "0");
  return {
    id: `jump-${timestamp.toString(36)}-${seq.toString(36)}`,
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    timestamp,
    type,
    words,
    exp: expFor(type, words),
  };
}

/**
 * 生成一批「补足 expGain」的标准记录，时间自今天向前每 10 条回退一天。
 * 缺口拼不出来时返回空数组。
 */
export function recordsForExpGain(
  expGain: number,
  now: number = Date.now(),
): TrainRecord[] {
  const big = Math.floor(expGain / BIG_EXP);
  const rest = expGain - big * BIG_EXP;
  const parts = decomposeExp(rest);
  if (!parts) return [];

  const planned: Array<{ type: ActionType; words: number }> = [
    ...Array.from({ length: big }, () => ({
      type: "learn" as const,
      words: BIG_WORDS,
    })),
    ...Array.from({ length: parts.learn }, () => ({
      type: "learn" as const,
      words: 10,
    })),
    ...Array.from({ length: parts.review }, () => ({
      type: "review" as const,
      words: 10,
    })),
  ];

  const anchor = now - 3_600_000; // 最近一条落在一小时前
  return planned
    .map((item, i) => {
      const dayOffset = -Math.floor(i / PER_DAY);
      const ts = anchor + dayOffset * 86_400_000 + (i % PER_DAY) * 60_000 + i;
      return makeRecord(item.type, ts, item.words);
    })
    .sort((a, b) => a.timestamp - b.timestamp);
}

export interface JumpPlan {
  /** 需要追加的记录 */
  records: TrainRecord[];
  /** 实际补足的缺口（可能比目标多 0~200 EXP） */
  gain: number;
  /** 补足后落点的累计经验 */
  landedExp: number;
}

/** 测试版精确补齐任意整数EXP门槛，生成独立调试记录；正式入口禁止调用。 */
export function planJump(
  currentExp: number,
  targetExp: number,
  now: number = Date.now(),
): JumpPlan | null {
  const desired = Math.round(targetExp) - Math.round(currentExp);
  if (desired <= 0) return null;

  const records = debugRecordsForExp(desired, now);
  return records.length
    ? { records, gain: desired, landedExp: currentExp + desired }
    : null;
}

/** 测试版的快捷跳转点 */
export interface JumpPreset {
  label: string;
  exp: number;
}

const expAt = (name: string, major?: string): number => {
  const level = REALMS.find(
    (r) => r.name === name && (major === undefined || r.major === major),
  );
  if (!level)
    throw new Error(
      `未知境界：${name}${major === undefined ? "" : `（${major}）`}`,
    );
  return level.startExp;
};

export const JUMP_PRESETS: JumpPreset[] = [
  { label: "斗者", exp: expAt("一星", "斗者") },
  { label: "斗师", exp: expAt("一星", "斗师") },
  { label: "大斗师", exp: expAt("一星", "大斗师") },
  { label: "斗灵", exp: expAt("一星", "斗灵") },
  { label: "斗王", exp: expAt("一星", "斗王") },
  { label: "斗皇", exp: expAt("一星", "斗皇") },
  { label: "斗宗", exp: expAt("一星", "斗宗") },
  { label: "斗尊", exp: expAt("一星", "斗尊") },
  { label: "九转巅峰", exp: expAt("一转", "斗尊") },
  { label: "半圣", exp: expAt("初级", "斗圣") },
  { label: "斗圣", exp: expAt("一星", "斗圣") },
  { label: "成帝前夜", exp: FINAL_EXP - 1 },
  { label: "斗帝", exp: FINAL_EXP },
];
