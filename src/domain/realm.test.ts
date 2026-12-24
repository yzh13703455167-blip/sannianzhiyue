import { describe, expect, it } from "vitest";
import { FINAL_EXP, LAST_LEVEL_INDEX, REALMS } from "../data/realms";
import {
  detectPromotion,
  formatRealmPath,
  formatRealmShort,
  isAscended,
  levelForExp,
  levelIndexForExp,
  progressForExp,
} from "./realm";

const indexOf = (name: string, major?: string) =>
  REALMS.findIndex(
    (r) => r.name === name && (major === undefined || r.major === major),
  );

/** 按名字取境界定义，避免在断言里重复写死经验门槛 */
const at = (name: string, major?: string) => REALMS[indexOf(name, major)]!;

describe("由经验推导境界", () => {
  it("0 经验即斗之气·一段", () => {
    expect(levelIndexForExp(0)).toBe(0);
    expect(levelForExp(0).name).toBe("一段");
    expect(formatRealmPath(levelForExp(0))).toBe("斗之气 · 一段");
  });

  it("恰好达到门槛即算突破进入该境界", () => {
    const first = REALMS[0]!;
    expect(levelIndexForExp(first.endExp - 1)).toBe(indexOf("一段"));
    expect(levelIndexForExp(first.endExp)).toBe(indexOf("二段"));
    for (const [name, major] of [
      ["一星", "斗者"],
      ["一星", "斗师"],
      ["一转", "斗尊"],
      ["初级", "斗圣"],
      ["一星", "斗圣"],
      ["斗帝"],
    ] as const) {
      const level = at(name, major);
      expect(levelIndexForExp(level.startExp)).toBe(level.index);
      expect(levelIndexForExp(level.startExp - 1)).toBe(level.index - 1);
    }
  });

  it("终点经验由境界表推导，抵达后不再产生新境界", () => {
    // 终点钉死具体数值：7300 小时 × 60 分钟 × 10 EXP
    expect(FINAL_EXP).toBe(4_380_000);
    expect(isAscended(FINAL_EXP)).toBe(true);
    expect(levelIndexForExp(FINAL_EXP)).toBe(LAST_LEVEL_INDEX);
    expect(levelIndexForExp(FINAL_EXP + 5000)).toBe(LAST_LEVEL_INDEX);
    expect(levelForExp(FINAL_EXP + 5000).name).toBe("斗帝");
  });

  it("非法经验按 0 处理，不会抛错", () => {
    expect(levelIndexForExp(-500)).toBe(0);
    expect(levelIndexForExp(Number.NaN)).toBe(0);
  });
});

describe("境界内进度", () => {
  it("一段 0 / 100", () => {
    const gain = at("一段").gain;
    expect(gain).toBe(100);
    const p = progressForExp(0);
    expect(p.neededInLevel).toBe(gain);
    expect(p.gainedInLevel).toBe(0);
    expect(p.ratio).toBe(0);
    expect(p.remaining).toBe(gain);
  });

  it("500 EXP 时一段完成一半", () => {
    const half = at("一段").gain / 2;
    const p = progressForExp(half);
    expect(p.ratio).toBeCloseTo(0.5, 6);
    expect(p.remaining).toBe(half);
  });

  it("抵达终点后经验条满格，且不再显示剩余", () => {
    const p = progressForExp(FINAL_EXP + 2000);
    expect(p.ascended).toBe(true);
    expect(p.ratio).toBe(1);
    expect(p.remainingToFinal).toBe(0);
  });

  it("整个过程境界不跳级：每次 +10 EXP 只能落在相邻境界或原地", { timeout: 20000 }, () => {
    let last = 0;
    for (let exp = 0; exp <= FINAL_EXP; exp += 10) {
      const idx = levelIndexForExp(exp);
      expect(idx - last === 0 || idx - last === 1).toBe(true);
      last = idx;
    }
    expect(last).toBe(LAST_LEVEL_INDEX);
  });
});

describe("升级检测", () => {
  it("未跨境界时不触发动画", () => {
    const r = detectPromotion(10, 30);
    expect(r.kind).toBe("none");
    expect(r.crossed).toBe(0);
  });

  it("普通小境界提升播放 level 动画", () => {
    const erDuan = at("二段");
    const r = detectPromotion(erDuan.startExp - 10, erDuan.startExp);
    expect(r.crossed).toBe(1);
    expect(r.kind).toBe("level");
    expect(r.toLevel.name).toBe("二段");
  });

  it("跨大境界时播放 major 动画", () => {
    const douZhe = at("一星", "斗者");
    const r = detectPromotion(douZhe.startExp - 10, douZhe.startExp);
    expect(r.kind).toBe("major");
    expect(r.fromLevel.name).toBe("九段");
    expect(r.toLevel.major).toBe("斗者");
    expect(r.toLevel.name).toBe("一星");
  });

  it("进入斗圣大境界同样是 major，落点是半圣初级", () => {
    const douSheng = at("初级", "斗圣");
    const r = detectPromotion(douSheng.startExp - 10, douSheng.startExp);
    expect(r.kind).toBe("major");
    expect(r.toLevel.major).toBe("斗圣");
    expect(r.toLevel.stage).toBe("半圣");
  });

  it("半圣高级 → 斗圣一星是同一大境界内的 stage 切换", () => {
    const star = at("一星", "斗圣");
    const r = detectPromotion(star.startExp - 10, star.startExp);
    expect(r.kind).toBe("stage");
    expect(r.toLevel.major).toBe("斗圣");
    expect(r.toLevel.stage).toBe("");
  });

  it("踏入九转巅峰播放 stage 动画，并标记 zhuanStarted", () => {
    const yiZhuan = at("一转", "斗尊");
    const r = detectPromotion(yiZhuan.startExp - 10, yiZhuan.startExp);
    expect(r.kind).toBe("stage");
    expect(r.toLevel.stage).toBe("九转巅峰");
    expect(r.toLevel.name).toBe("一转");
    expect(r.zhuanStarted).toBe(true);
  });

  it("九转之间是普通 level，不会再触发 stage", () => {
    const r = detectPromotion(
      at("二转", "斗尊").startExp,
      at("三转", "斗尊").startExp,
    );
    expect(r.kind).toBe("level");
    expect(r.toLevel.name).toBe("三转");
    expect(r.zhuanStarted).toBe(false);
  });

  it("一次跨越多个境界时按最高档位播放", () => {
    const r = detectPromotion(0, at("一星", "斗者").startExp);
    expect(r.kind).toBe("major");
    expect(r.crossed).toBeGreaterThan(1);
    expect(r.passed.length).toBe(r.crossed);
  });

  it("抵达终点播放 final，且只播一次", () => {
    const first = detectPromotion(FINAL_EXP - 100, FINAL_EXP);
    expect(first.kind).toBe("final");
    expect(first.ascendedNow).toBe(true);

    const again = detectPromotion(FINAL_EXP, FINAL_EXP + 100);
    expect(again.kind).toBe("none");
    expect(again.ascendedNow).toBe(false);
  });
});

describe("境界展示名", () => {
  it("完整名带大境界、阶段、小境界", () => {
    const level = REALMS[indexOf("三转", "斗尊")]!;
    expect(formatRealmPath(level)).toBe("斗尊 · 九转巅峰 · 三转");
  });

  it("简短名只留小境界与细分", () => {
    expect(formatRealmShort(REALMS[indexOf("斗帝")]!)).toBe("斗帝 · 万火归心");
    expect(formatRealmShort(REALMS[indexOf("五段")]!)).toBe("五段");
  });
});
