import { levelForExp } from "./realm";
import { describe, expect, it } from "vitest";
import {
  DEBUG_KEY,
  debugRecordsForExp,
  isDebugEnabled,
  setDebugEnabled,
} from "./debugMode";

function memory(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, v),
  } as Storage;
}

describe("调试模式开关", () => {
  it("默认关闭，开了能读到", () => {
    const storage = memory();
    expect(isDebugEnabled(storage)).toBe(false);
    setDebugEnabled(true, storage);
    expect(storage.getItem(DEBUG_KEY)).toBe("1");
    expect(isDebugEnabled(storage)).toBe(true);
    setDebugEnabled(false, storage);
    expect(isDebugEnabled(storage)).toBe(false);
  });
});

describe("提升一星的调试记录", () => {
  it("经验为 0 时不产生记录", () => {
    expect(debugRecordsForExp(0)).toEqual([]);
  });

  it("一条记录就能覆盖常见门槛", () => {
    const [record] = debugRecordsForExp(850);
    expect(record!.exp).toBe(850);
    expect(record!.exp).toBe(record!.words * record!.expPerWord);
    expect(record!.label).toBe("调试·提升");
  });

  it("超过单条上限时拆成多条，总和不变", () => {
    const records = debugRecordsForExp(25_000);
    expect(records.length).toBe(3);
    expect(records.reduce((sum, r) => sum + r.exp, 0)).toBe(25_000);
    for (const r of records) {
      expect(r.exp).toBe(r.words * r.expPerWord);
      expect(r.words).toBeLessThanOrEqual(10_000);
      expect(r.expPerWord).toBeLessThanOrEqual(10_000);
    }
  });
});

import {
  debugExperience,
  MAX_DEBUG_EXP,
  withdrawDebugExperience,
} from "./debugMode";
import { createRecord } from "./records";
import { buildSaveFile, parseSaveFile } from "./storage";
describe("自定义调试经验与撤回", () => {
  it("拒绝非整数、无穷与超上限数值，避免卡死", () => {
    for (const value of [NaN, Infinity, -1, 0.5, MAX_DEBUG_EXP + 1])
      expect(debugRecordsForExp(value)).toEqual([]);
  });
  it("同一毫秒多次获得也不产生重复 id", () => {
    const records = [
      ...debugRecordsForExp(20000, 1000),
      ...debugRecordsForExp(20000, 1000),
    ];
    expect(new Set(records.map((r) => r.id)).size).toBe(records.length);
  });
  it("按数值从最新调试经验撤回，绝不删除真实学习", () => {
    const study = createRecord("learn", 100);
    const records = [study, ...debugRecordsForExp(25000)];
    const before = JSON.stringify(records);
    const result = withdrawDebugExperience(records, 12345);
    expect(result.removed).toBe(12345);
    expect(debugExperience(result.records)).toBe(12655);
    expect(result.records.find((r) => r.id === study.id)).toMatchObject({
      exp: 1000,
      words: 100,
    });
    expect(JSON.stringify(records)).toBe(before);
    expect(parseSaveFile(buildSaveFile(result.records)).ok).toBe(true);
  });
  it("不足余额及非法撤回不修改记录", () => {
    const records = debugRecordsForExp(100);
    for (const n of [0, -1, 101, NaN, Infinity, 1.5]) {
      const result = withdrawDebugExperience(records, n);
      expect(result.removed).toBe(0);
      expect(result.records).toEqual(records);
    }
  });
  it("全部撤回可回到零经验，重复撤回安全", () => {
    const records = debugRecordsForExp(10000);
    const result = withdrawDebugExperience(records, 10000);
    expect(result.records).toEqual([]);
    expect(
      levelForExp(result.records.reduce((n, r) => n + r.exp, 0)).index,
    ).toBe(0);
    expect(withdrawDebugExperience(result.records, 1).removed).toBe(0);
  });
  it("撤回后按剩余经验降阶且存档合法", () => {
    const study = [createRecord("learn", 199)];
    const boosted = [...study, ...debugRecordsForExp(10000)];
    expect(
      levelForExp(boosted.reduce((n, r) => n + r.exp, 0)).index,
    ).toBeGreaterThan(0);
    const result = withdrawDebugExperience(boosted, 10000);
    expect(
      levelForExp(result.records.reduce((n, r) => n + r.exp, 0)).index,
    ).toBe(levelForExp(1990).index);
    expect(result.records.reduce((n, r) => n + r.exp, 0)).toBe(1990);
    expect(parseSaveFile(buildSaveFile(result.records)).ok).toBe(true);
  });
});
