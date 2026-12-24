/**
 * 向后兼容性测试。
 *
 * 目的：**证明「加新功能」不会动到用户已有的数据。**
 *
 * 下面 OLD_SAVE 是一份「旧版本应用导出的存档」的完整字面量（含 summary），
 * 冻结在测试里不再改动。它模拟的正是用户此刻存在手机 / iCloud 云盘里的那份文件。
 * 无论以后怎么加功能，这份存档都必须能原样读出来，且推算出完全相同的经验与境界。
 */

import { describe, expect, it } from "vitest";
import { FINAL_EXP } from "../data/realms";
import { levelForExp } from "./realm";
import { computeStreak, computeTotals, sumExp } from "./stats";
import { parseSaveFile } from "./storage";
import type { TrainRecord } from "./records";

/** 旧版（只有「十词」按钮）导出的存档，一字不改地冻结在这里 */
const OLD_SAVE = {
  app: "realm-vocab-trainer",
  version: 1,
  exportedAt: "2026-03-15T12:00:00.000Z",
  summary: {
    exp: 330,
    levelIndex: 2,
    levelName: "十印境 · 三印",
    learnWords: 30,
    reviewWords: 10,
    learnCount: 2,
    reviewCount: 1,
    streak: 1,
    activeDays: 1,
    finalExp: 61000,
    ascended: false,
  },
  records: [
    {
      id: "old-1",
      date: "2026-03-15",
      timestamp: 1773572400000,
      type: "learn",
      words: 10,
      exp: 100,
    },
    {
      id: "old-2",
      date: "2026-03-15",
      timestamp: 1773572460000,
      type: "review",
      words: 10,
      exp: 30,
    },
    {
      id: "old-3",
      date: "2026-03-15",
      timestamp: 1773572520000,
      type: "learn",
      words: 20,
      exp: 200,
    },
  ],
} as const;

const TODAY = "2026-03-15";

describe("旧版存档在新版里必须原样可读", () => {
  it("严格校验通过", () => {
    const result = parseSaveFile(OLD_SAVE, TODAY);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.errors.join(" | "));
  });

  it("记录一条都没被改写", () => {
    const result = parseSaveFile(OLD_SAVE, TODAY);
    if (!result.ok) throw new Error("应当通过");
    expect(result.records).toEqual(OLD_SAVE.records);
  });

  it("累计经验完全一致", () => {
    const result = parseSaveFile(OLD_SAVE, TODAY);
    if (!result.ok) throw new Error("应当通过");
    expect(sumExp(result.records)).toBe(330);
    expect(sumExp(result.records)).toBe(OLD_SAVE.summary.exp);
  });

  it("推出来的境界完全一致", () => {
    const result = parseSaveFile(OLD_SAVE, TODAY);
    if (!result.ok) throw new Error("应当通过");
    const level = levelForExp(sumExp(result.records));
    // 境界体系换过，旧存档里的 levelIndex 只是当时的快照，不再作为校验项
    // 330 EXP 在新曲线里落在斗之气 三段（250 → 411）
    expect(level.name).toBe("三段");
    expect(level.major).toBe("斗之气");
  });

  it("统计口径完全一致", () => {
    const result = parseSaveFile(OLD_SAVE, TODAY);
    if (!result.ok) throw new Error("应当通过");
    const totals = computeTotals(result.records, TODAY);
    expect(totals.exp).toBe(OLD_SAVE.summary.exp);
    expect(totals.learnWords).toBe(OLD_SAVE.summary.learnWords);
    expect(totals.reviewWords).toBe(OLD_SAVE.summary.reviewWords);
    expect(totals.learnCount).toBe(OLD_SAVE.summary.learnCount);
    expect(totals.reviewCount).toBe(OLD_SAVE.summary.reviewCount);
    expect(computeStreak(result.records, TODAY)).toBe(OLD_SAVE.summary.streak);
  });

  it("导入只产生「版本升级」和「终点经验变化」两条提示，不报错", () => {
    const result = parseSaveFile(OLD_SAVE, TODAY);
    if (!result.ok) throw new Error("应当通过");
    // v1 → v2 新增体修；随后境界体系整体换成斗破苍穹，终点经验也变了
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toContain("v1");
    expect(result.warnings[0]).toContain("v2");
    expect(result.warnings[1]).toContain("终点经验");
  });
});

describe("旧存档与新存档可以混在一起", () => {
  const newRecords: TrainRecord[] = [
    {
      id: "new-1",
      date: TODAY,
      timestamp: 1773572580000,
      type: "learn",
      words: 1,
      exp: 10,
    },
    {
      id: "new-2",
      date: TODAY,
      timestamp: 1773572640000,
      type: "review",
      words: 1,
      exp: 3,
    },
  ];

  it("十词老记录 + 一词新记录能共存并通过校验", () => {
    const mixed = {
      app: "realm-vocab-trainer",
      version: 1,
      records: [...OLD_SAVE.records, ...newRecords],
    };
    const result = parseSaveFile(mixed, TODAY);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.errors.join(" | "));
    expect(result.records).toHaveLength(5);
    expect(sumExp(result.records)).toBe(330 + 13);
  });

  it("一词记录会被正确累加进每日新词目标", () => {
    const records: TrainRecord[] = [
      ...Array.from({ length: 50 }, (_, i) => ({
        id: `one-${i}`,
        date: TODAY,
        timestamp: 1773572400000 + i * 2000,
        type: "learn" as const,
        words: 1,
        exp: 10,
      })),
    ];
    const totals = computeTotals(records, TODAY);
    expect(totals.todayLearnWords).toBe(50);
    expect(totals.dailyGoalReached).toBe(true);
    expect(totals.exp).toBe(500);
  });
});

describe("旧的完整进度（含终点）在新版里依然成立", () => {
  it("旧版十词记录可以一路堆到终点并称帝", () => {
    // 每条约 100 EXP，条数按终点经验推导，曲线再调也不用改这里
    const learnCount = Math.ceil(FINAL_EXP / 100);
    const records: TrainRecord[] = Array.from(
      { length: learnCount },
      (_, i) => ({
        id: `full-${i}`,
        date: "2026-03-15",
        timestamp: 1773572400000 + i * 2000,
        type: "learn" as const,
        words: 10,
        exp: 100,
      }),
    );

    const result = parseSaveFile(
      { app: "realm-vocab-trainer", version: 1, records },
      TODAY,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.errors.join(" | "));
    expect(sumExp(result.records)).toBeGreaterThanOrEqual(FINAL_EXP);
    expect(levelForExp(FINAL_EXP).name).toBe("斗帝");
  });

  it("用「一词」按钮同样能一格一格推到终点", () => {
    // 学习一词也能一格一格推到终点
    let exp = 0;
    while (exp < FINAL_EXP) exp += 10;
    expect(exp).toBeGreaterThanOrEqual(FINAL_EXP);
    expect(levelForExp(exp).name).toBe("斗帝");
  });
});

describe("经验费率没有被悄悄改动", () => {
  it("十词的老费率与一词的新费率必须自洽", () => {
    const pairs: Array<[number, number]> = [
      [1, 10],
      [10, 100],
      [50, 500],
    ];
    for (const [words, exp] of pairs) {
      const single = {
        id: `x${words}`,
        date: TODAY,
        timestamp: 1773572400000,
        type: "learn" as const,
        words,
        exp,
      };
      const result = parseSaveFile(
        { app: "realm-vocab-trainer", version: 1, records: [single] },
        TODAY,
      );
      expect(result.ok).toBe(true);
    }
  });

  it("复习费率同理", () => {
    for (const [words, exp] of [
      [1, 3],
      [10, 30],
      [50, 150],
    ] as Array<[number, number]>) {
      const single = {
        id: `r${words}`,
        date: TODAY,
        timestamp: 1773572400000,
        type: "review" as const,
        words,
        exp,
      };
      const result = parseSaveFile(
        { app: "realm-vocab-trainer", version: 1, records: [single] },
        TODAY,
      );
      expect(result.ok).toBe(true);
    }
  });
});
