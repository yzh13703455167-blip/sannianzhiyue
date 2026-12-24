import { expect, it } from "vitest";
import { buildSaveFile, parseSaveFile } from "./storage";
import { levelForExp, progressForExp } from "./realm";
import { normalizeDoc } from "./cloud/doc";
import { stripRetiredRecordFields } from "./retiredData";
const record = {
  id: "old",
  date: "2026-11-09",
  timestamp: 1794182400000,
  type: "custom" as const,
  words: 200,
  expPerWord: 12,
  exp: 2400,
  label: "专注",
  unit: "分钟",
  advanceCosts: [],
};
it("旧版停留境界的存档按总经验自动重算，记录经验不变", () => {
  const result = parseSaveFile({
    app: "realm-vocab-trainer",
    version: 2,
    records: [record],
  });
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.records[0]).toMatchObject({
      exp: 2400,
      words: 200,
      expPerWord: 12,
    });
    expect(result.records[0]).not.toHaveProperty("advanceCosts");
    expect(levelForExp(2400).index).toBe(10);
  }
});
it("门槛一到自动升级，超过多个门槛可以连续晋级", () => {
  expect(levelForExp(99).index).toBe(0);
  expect(levelForExp(100).index).toBe(1);
  expect(levelForExp(5000).index).toBe(17);
  expect(progressForExp(2400).gainedInLevel).toBe(244);
});
it("旧字段内容无效也不再拒绝合法学习记录", () => {
  expect(
    parseSaveFile({
      app: "realm-vocab-trainer",
      version: 2,
      records: [{ ...record, advanceCosts: "obsolete" }],
    }).ok,
  ).toBe(true);
});
it("导出、云规范化和旧快照清理不再带回旧字段", () => {
  expect(buildSaveFile([record]).records[0]).not.toHaveProperty("advanceCosts");
  expect(normalizeDoc({ records: [record] }).doc.records[0]).not.toHaveProperty(
    "advanceCosts",
  );
  expect(stripRetiredRecordFields(record)).not.toHaveProperty("advanceCosts");
  expect(record.advanceCosts).toEqual([]);
});
