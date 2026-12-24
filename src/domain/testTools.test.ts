vi.mock("../config/variant", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../config/variant")>()),
  IS_TEST: true,
}));
import { describe, expect, it, vi } from "vitest";
import { FINAL_EXP, REALMS } from "../data/realms";
import { expFor } from "./records";
import { isAscended, levelForExp } from "./realm";
import { sumExp } from "./stats";
import {
  decomposeExp,
  planJump,
  recordsForExpGain,
  JUMP_PRESETS,
} from "./testTools";

/** 按名字取境界门槛，避免把经验值重复写死在断言里 */
const startExpOf = (name: string, major?: string): number => {
  const level = REALMS.find(
    (r) => r.name === name && (major === undefined || r.major === major),
  );
  if (!level) throw new Error(`未找到境界：${name} ${major ?? ""}`);
  return level.startExp;
};

describe("经验缺口的拆解", () => {
  it("能拆出常见的标准组合", () => {
    expect(decomposeExp(0)).toEqual({ learn: 0, review: 0 });
    expect(decomposeExp(30)).toEqual({ learn: 0, review: 1 });
    expect(decomposeExp(100)).toEqual({ learn: 1, review: 0 });
    expect(decomposeExp(200)).toEqual({ learn: 2, review: 0 });
    expect(decomposeExp(1100)).toEqual({ learn: 11, review: 0 });
    expect(decomposeExp(120)).toEqual({ learn: 0, review: 4 });
  });

  it("拆出来的组合必须精确等于缺口", () => {
    for (let exp = 0; exp <= 4000; exp += 10) {
      const parts = decomposeExp(exp);
      if (!parts) continue;
      expect(parts.learn * 100 + parts.review * 30).toBe(exp);
      expect(parts.learn).toBeGreaterThanOrEqual(0);
      expect(parts.review).toBeGreaterThanOrEqual(0);
    }
  });

  it("小缺口里确实有几个拼不出来，如实返回 null", () => {
    for (const exp of [10, 20, 40, 50, 70, 80, 110, 140, 170]) {
      expect(decomposeExp(exp)).toBeNull();
    }
  });

  it("200 以上所有 10 的倍数都能拆出来", () => {
    for (let exp = 200; exp <= 8000; exp += 10) {
      expect(decomposeExp(exp)).not.toBeNull();
    }
  });

  it("负数与非整数一律拒绝", () => {
    expect(decomposeExp(-100)).toBeNull();
    expect(decomposeExp(15)).toBeNull();
    expect(decomposeExp(Number.NaN)).toBeNull();
  });
});

describe("快进记录", () => {
  it("生成的记录条数与经验精确匹配，且每条都符合正式的经验规则", () => {
    for (const gain of [100, 1900, 3990, 7070, 990, 18500, 24730]) {
      const records = recordsForExpGain(
        gain,
        Date.parse("2026-03-15T20:00:00"),
      );
      expect(sumExp(records)).toBe(gain);
      for (const r of records) {
        expect(r.exp).toBe(expFor(r.type, r.words));
        expect(r.words % 10).toBe(0);
        expect(r.words).toBeGreaterThan(0);
        expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
      expect(new Set(records.map((r) => r.id)).size).toBe(records.length);
    }
  });

  it("时间铺在多个自然日上，便于统计页展示", () => {
    const records = recordsForExpGain(5000, Date.parse("2026-03-15T20:00:00"));
    const days = new Set(records.map((r) => r.date));
    expect(days.size).toBeGreaterThan(1);
  });
});

describe("快进规划", () => {
  const now = Date.parse("2026-03-15T20:00:00");

  it("目标不高于当前经验时不产生任何动作", () => {
    expect(planJump(2000, 2000, now)).toBeNull();
    expect(planJump(2000, 500, now)).toBeNull();
  });

  it("从 0 精确推到斗者门口", () => {
    const target = startExpOf("一星", "斗者");
    const plan = planJump(0, target, now)!;
    expect(plan.landedExp).toBe(target);
    expect(sumExp(plan.records)).toBe(target);
    expect(levelForExp(target).name).toBe("一星");
    expect(levelForExp(target).major).toBe("斗者");
  });

  it("推到九转门口并落在斗尊九转巅峰", () => {
    const target = startExpOf("一转", "斗尊");
    const plan = planJump(0, target, now)!;
    expect(plan.landedExp).toBe(target);
    expect(levelForExp(plan.landedExp).stage).toBe("九转巅峰");
    expect(levelForExp(plan.landedExp).name).toBe("一转");
  });

  it("推到斗帝门槛落到斗帝", () => {
    const target = startExpOf("斗帝");
    const plan = planJump(0, target, now)!;
    expect(plan.landedExp).toBeGreaterThanOrEqual(target);
    expect(levelForExp(plan.landedExp).name).toBe("斗帝");
  });

  it("推到终点完成斗帝之路，且经验如实累加", () => {
    const plan = planJump(0, FINAL_EXP, now)!;
    expect(plan.landedExp).toBeGreaterThanOrEqual(FINAL_EXP);
    expect(isAscended(plan.landedExp)).toBe(true);
    expect(levelForExp(plan.landedExp).name).toBe("斗帝");
  });

  it("目标不是10的倍数也精确抵达门槛", () => {
    // 半圣中级（斗圣 · stage=半圣）门槛，故意多要 7 点
    const banSheng = REALMS.find(
      (r) => r.stage === "半圣" && r.name === "中级",
    )!;
    const target = banSheng.startExp + 7;
    const plan = planJump(0, target, now)!;
    expect(plan.landedExp).toBeGreaterThanOrEqual(target);
    expect(plan.landedExp).toBe(target);
    expect(levelForExp(plan.landedExp).major).toBe("斗圣");
    expect(levelForExp(plan.landedExp).stage).toBe("半圣");
    expect(sumExp(plan.records)).toBe(plan.gain);
  });

  it("从任意已有进度继续推进都能落在目标境界", () => {
    let exp = 0;
    for (const preset of JUMP_PRESETS) {
      const plan = planJump(exp, preset.exp, now);
      if (!plan) continue;
      exp = plan.landedExp;
      expect(exp).toBeGreaterThanOrEqual(preset.exp);
      expect(levelForExp(exp).index).toBeGreaterThanOrEqual(
        levelForExp(preset.exp).index,
      );
    }
    expect(isAscended(exp)).toBe(true);
  });

  it("累加到终点后再推进不会越过终点产生新境界", () => {
    const plan = planJump(FINAL_EXP, FINAL_EXP + 2000, now)!;
    expect(isAscended(plan.landedExp)).toBe(true);
    expect(levelForExp(plan.landedExp).index).toBe(
      levelForExp(FINAL_EXP).index,
    );
  });
});
