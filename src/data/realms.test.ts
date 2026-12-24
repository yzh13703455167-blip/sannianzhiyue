import { describe, expect, it } from "vitest";
import {
  FINAL_EXP,
  LAST_LEVEL_INDEX,
  MAJOR_ORDER,
  REALMS,
  STARS_PER_REALM,
  ZHUAN_END_EXP,
  ZHUAN_LEVELS,
  ZHUAN_START_EXP,
  ZHUAN_TOTAL,
  chineseNumber,
} from "./realms";

const byName = (name: string, major?: string) => {
  const found = REALMS.find(
    (r) => r.name === name && (major === undefined || r.major === major),
  );
  if (!found) throw new Error(`未找到境界：${name} ${major ?? ""}`);
  return found;
};

const levelsOf = (major: string) => REALMS.filter((r) => r.major === major);

describe("境界表结构", () => {
  it("共 103 级：斗之气 9 + 八大境界 72 + 九转 9 + 半圣 3 + 斗圣九星 9 + 斗帝 1", () => {
    expect(REALMS).toHaveLength(
      9 + 8 * STARS_PER_REALM + ZHUAN_TOTAL + 3 + STARS_PER_REALM + 1,
    );
    expect(REALMS).toHaveLength(103);
    expect(LAST_LEVEL_INDEX).toBe(REALMS.length - 1);
  });

  it("累计经验严格递增且首尾相接，不存在跳级空洞", () => {
    expect(REALMS[0]!.startExp).toBe(0);
    for (let i = 0; i < REALMS.length; i += 1) {
      const level = REALMS[i]!;
      expect(level.index).toBe(i);
      expect(level.endExp).toBe(level.startExp + level.gain);
      if (i > 0) {
        expect(level.startExp).toBe(REALMS[i - 1]!.endExp);
        expect(level.startExp).toBeGreaterThan(REALMS[i - 1]!.startExp);
      }
    }
    expect(REALMS[REALMS.length - 1]!.endExp).toBe(FINAL_EXP);
  });

  it("每一境都不比上一境便宜", () => {
    for (let i = 1; i < REALMS.length - 1; i += 1) {
      expect(REALMS[i]!.gain).toBeGreaterThan(REALMS[i - 1]!.gain);
    }
  });

  it("所有境界 id 唯一", () => {
    expect(new Set(REALMS.map((r) => r.id)).size).toBe(REALMS.length);
  });

  it("十一个大境界齐全且顺序固定", () => {
    // 顺序以境界表为准推导，改名时不用再逐字维护一份名单
    const majors = [...new Set(REALMS.map((r) => r.major))];
    expect(MAJOR_ORDER).toEqual(majors);
    expect(MAJOR_ORDER).toHaveLength(11);
    expect(MAJOR_ORDER[0]).toBe("斗之气");
    expect(MAJOR_ORDER[MAJOR_ORDER.length - 1]).toBe("斗帝");
    // 半圣已归入斗圣，不再是大境界
    expect(MAJOR_ORDER).not.toContain("半圣");
  });
});

describe("细分级数（原著设定）", () => {
  it("斗之气是一至九段，没有十段", () => {
    const duan = levelsOf("斗之气");
    expect(duan).toHaveLength(9);
    expect(duan.map((l) => l.name)).toEqual([
      "一段",
      "二段",
      "三段",
      "四段",
      "五段",
      "六段",
      "七段",
      "八段",
      "九段",
    ]);
    expect(REALMS.some((l) => l.name === "十段")).toBe(false);
  });

  it("斗者到斗尊都是九星", () => {
    for (const major of [
      "斗者",
      "斗师",
      "大斗师",
      "斗灵",
      "斗王",
      "斗皇",
      "斗宗",
      "斗尊",
    ]) {
      const stars = levelsOf(major).filter((l) => l.stage === "");
      expect(stars).toHaveLength(9);
      expect(stars[0]!.name).toBe("一星");
      expect(stars[8]!.name).toBe("九星");
    }
  });

  it("斗尊巅峰是一至九转", () => {
    expect(ZHUAN_LEVELS).toHaveLength(9);
    expect(ZHUAN_LEVELS[0]!.name).toBe("一转");
    expect(ZHUAN_LEVELS[8]!.name).toBe("九转");
    expect(ZHUAN_LEVELS.every((l) => l.stage === "九转巅峰")).toBe(true);
    expect(ZHUAN_LEVELS[8]!.detail).toBe("九转成圣");
    expect(ZHUAN_START_EXP).toBe(506_222);
    expect(ZHUAN_END_EXP).toBe(1_021_874);
  });

  it("九转之后是斗圣·半圣（初/中/高级），再到斗圣九星", () => {
    // 半圣不再是独立大境界，而是斗圣大境里的一个 stage
    const banSheng = REALMS.filter((l) => l.stage === "半圣");
    expect(banSheng.map((l) => l.name)).toEqual(["初级", "中级", "高级"]);
    expect(banSheng.map((l) => l.major)).toEqual(["斗圣", "斗圣", "斗圣"]);

    const lastZhuan = ZHUAN_LEVELS[8]!;
    expect(banSheng[0]!.index).toBe(lastZhuan.index + 1);
    const shengStars = levelsOf("斗圣").filter((l) => l.stage === "");
    expect(shengStars[0]!.index).toBe(banSheng[2]!.index + 1);
  });

  it("斗圣九星，斗帝只有一级且无星无品", () => {
    const sheng = levelsOf("斗圣").filter((l) => l.stage === "");
    expect(sheng).toHaveLength(9);
    expect(sheng.map((l) => l.name)).toEqual(
      Array.from({ length: 9 }, (_, i) => `${chineseNumber(i + 1)}星`),
    );

    const di = levelsOf("斗帝");
    expect(di).toHaveLength(1);
    expect(di[0]!.name).toBe("斗帝");
    expect(di[0]!.isFinal).toBe(true);
    // 7300小时即到斗帝，不额外添加帝境圆满门槛。
    expect(di[0]!.gain).toBe(0);
  });
});

describe("关键门槛", () => {
  const checkpoints: Array<[string, string, number, string?]> = [
    ["一段", "斗之气", 0],
    ["九段", "斗之气", 1486],
    ["一星", "斗者", 1817],
    ["九星", "斗者", 4777],
    ["一星", "斗师", 5265],
    ["一星", "大斗师", 10404],
    ["一星", "斗灵", 18395],
    ["九星", "斗王", 49585],
    ["九星", "斗宗", 197203],
    ["九星", "斗尊", 466870],
    ["一转", "斗尊", 506222],
    ["九转", "斗尊", 872957],
    ["初级", "斗圣", 1021874, "半圣"],
    ["高级", "斗圣", 1335387, "半圣"],
    ["一星", "斗圣", 1558138],
    ["九星", "斗圣", 3648061],
    ["斗帝", "斗帝", 4380000],
  ];

  it.each(checkpoints)("%s（%s）从 %i 起", (name, major, start, stage) => {
    const level = byName(name, major);
    if (stage !== undefined) expect(level.stage).toBe(stage);
    expect(level.startExp).toBe(start);
  });

  it("终点经验 = 4,380,000（7300 小时 × 60 分钟 × 10 EXP）", () => {
    expect(FINAL_EXP).toBe(4_380_000);
  });
});

describe("突破档位", () => {
  it("进入新大境界是 major，九转与半圣层级是 stage，其余是 level", () => {
    expect(REALMS[0]!.breakthroughIn).toBe("none");
    expect(byName("一星", "斗者").breakthroughIn).toBe("major");
    expect(byName("二星", "斗者").breakthroughIn).toBe("level");
    expect(byName("一转", "斗尊").breakthroughIn).toBe("stage");
    expect(byName("二转", "斗尊").breakthroughIn).toBe("level");
    // 九转 → 斗圣·半圣初级：跨入斗圣大境界
    expect(byName("初级", "斗圣").breakthroughIn).toBe("major");
    // 半圣高级 → 斗圣一星：同一大境界内的 stage 切换
    expect(byName("一星", "斗圣").breakthroughIn).toBe("stage");
    expect(byName("斗帝").breakthroughIn).toBe("major");
  });
});

describe("中文数字", () => {
  it("覆盖 1..99 的常见读法", () => {
    expect(chineseNumber(1)).toBe("一");
    expect(chineseNumber(9)).toBe("九");
    expect(chineseNumber(10)).toBe("十");
    expect(chineseNumber(11)).toBe("十一");
    expect(chineseNumber(20)).toBe("二十");
    expect(chineseNumber(38)).toBe("三十八");
    expect(chineseNumber(99)).toBe("九十九");
  });
});

it("早期短反馈、跨境突破陡增、整数门槛与总量", () => {
  expect(REALMS[2]!.startExp).toBe(250); // 首轮25分钟到三段
  expect(REALMS[REALMS.length - 1]!.startExp).toBe(FINAL_EXP);
  expect(REALMS.every((r) => Number.isInteger(r.gain))).toBe(true);
  const jumps: [number, number][] = [
    [53, 1.6],
    [62, 1.8],
    [71, 1.95],
    [89, 2.8],
    [92, 1.35],
    [101, 2.4],
  ];
  for (const [i, min] of jumps)
    expect(REALMS[i]!.gain / REALMS[i - 1]!.gain).toBeGreaterThan(min);
  expect(
    REALMS.slice(9, 17)
      .map((r, i) => REALMS[i + 10]!.gain - r.gain)
      .slice(-1)[0],
  ).toBeGreaterThan(REALMS[10]!.gain - REALMS[9]!.gain);
});
