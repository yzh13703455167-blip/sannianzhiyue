import { describe, it, expect, vi } from "vitest";
import {
  createFocusSession,
  elapsedMs,
  finishFocus,
  focusRecord,
  pauseFocus,
  resumeFocus,
  loadFocusSession,
  saveFocusSession,
  restSeconds,
  loadFocusPreset,
  FOCUS_SESSION_KEY,
  type FocusSession,
} from "./focusSession";
import { focusSecondsByDate, completedOnDate } from "./focusTime";
import {
  buildSaveFile,
  parseSaveFile,
  loadFromStorage,
  saveToStorage,
} from "./storage";
import { normalizeDoc, mergeDocs, docFromRecords } from "./cloud/doc";
import {
  defaultStudySettings,
  mergeStudySettings,
  categoryFor,
  goalProgress,
  planProgress,
  saveStudySettings,
  loadStudySettings,
} from "./studySettings";
import { focusSummary } from "./focusStats";
import { computeTotals, sumExp } from "./stats";
import { salvageRecords } from "./recovery";
import { cultivationJourney, studyAchievements } from "./journey";
import { MAX_RECORD_WORDS, type TrainRecord } from "./records";
const at = new Date(2026, 10, 13, 23, 59, 50).getTime();
const storage = () => {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
    removeItem: (k: string) => map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  } satisfies Storage;
};
describe("真实时间与会话恢复", () => {
  it("保留旧版正计时会话的恢复、记录和经验兼容", () => {
    const started: FocusSession = {
      ...createFocusSession("阅读", 25, "cat_read", at),
      minutes: null,
      durationMs: MAX_RECORD_WORDS * 6000,
    };
    const paused = pauseFocus(started, at + 15500);
    const store = storage();
    saveFocusSession(paused, store);
    const loaded = loadFocusSession(store)!;
    expect(loaded).toEqual(paused);
    expect(elapsedMs(loaded, at + 60000)).toBe(15500);

    const resumed = resumeFocus(loaded, at + 60000);
    const now = at + 60000 + 185 * 60000 + 2500;
    const record = focusRecord(resumed, false, now)!;
    expect(record).toMatchObject({
      categoryId: "cat_read",
      focusSeconds: 11118,
      exp: 1853,
      focusCompleted: false,
      endedAt: now,
    });
    expect(record.testOnly).toBeUndefined();
    expect(record.focusSegments).toHaveLength(2);
    expect(parseSaveFile(buildSaveFile([record])).ok).toBe(true);
    expect(normalizeDoc({ records: [record] }).doc.records).toEqual([record]);
    expect(completedOnDate([record], "2026-11-14")).toBe(0);

    const bounded = focusRecord(started, false, at + 24 * 3600000)!;
    expect(bounded.exp).toBe(10000);
    expect(parseSaveFile(buildSaveFile([bounded])).ok).toBe(true);
  });
  it("旧正计时快捷选项不能再次启动，倒计时快捷选项保留", () => {
    const store = storage();
    const key = FOCUS_SESSION_KEY.replace(/focus-session$/, "focus-preset");
    vi.stubGlobal("localStorage", store);
    try {
      store.setItem(key, JSON.stringify({ categoryId: "cat_default", minutes: null }));
      expect(loadFocusPreset()).toBeNull();
      expect(() => createFocusSession("背单词", null as unknown as number)).toThrow();
      store.setItem(key, JSON.stringify({ categoryId: "cat_default", minutes: 45 }));
      expect(loadFocusPreset()).toEqual({ categoryId: "cat_default", minutes: 45 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("已保存的十小时正计时记录原样保留，经验不回溯调整", () => {
    const legacy: FocusSession = {
      ...createFocusSession("背单词", 25, "cat_default", at),
      minutes: null,
      durationMs: MAX_RECORD_WORDS * 6000,
    };
    const record = focusRecord(legacy, false, at + 10 * 3600000)!;
    const store = storage();
    saveToStorage([record], store);
    expect(record.focusSeconds).toBe(36000);
    expect(record.exp).toBe(6000);
    expect(loadFromStorage(store).records).toEqual([record]);
    expect(normalizeDoc({ records: [record] }).doc.records).toEqual([record]);
    const imported = parseSaveFile(buildSaveFile([record]));
    expect(imported.ok && imported.records).toEqual([record]);
  });
  it("刷新保留开始、暂停区间和分类；暂停与确认期间不计时", () => {
    const s = createFocusSession("数学", 25, "cat_math", at),
      paused = pauseFocus(s, at + 12345),
      store = storage();
    saveFocusSession(paused, store);
    const loaded = loadFocusSession(store)!;
    expect(loaded).toEqual(paused);
    expect(elapsedMs(loaded, at + 999999)).toBe(12345);
    const continued = resumeFocus(loaded, at + 100000),
      r = focusRecord(continued, false, at + 107655)!;
    expect(r.focusSeconds).toBe(20);
    expect(r.exp).toBe(3);
    expect(r.timestamp).toBe(at);
    expect(r.categoryId).toBe("cat_math");
    expect(r.focusSegments).toHaveLength(2);
  });
  it.each([
    [5999, 0],
    [6000, 1],
    [11999, 1],
    [12000, 2],
  ])("%i毫秒只结算完整的6秒：%iEXP", (ms, exp) => {
    const r = focusRecord(
      createFocusSession("阅读", 25, undefined, at),
      false,
      at + ms,
    )!;
    expect(r.exp).toBe(exp);
    expect(parseSaveFile(buildSaveFile([r])).ok).toBe(true);
    expect(normalizeDoc({ records: [r] }).doc.records).toEqual([r]);
  });
  it("一秒到五秒的零经验记录可导入、云合并和抢救，不丢实际时长", () => {
    const r = focusRecord(
      createFocusSession("阅读", 25, undefined, at),
      false,
      at + 3000,
    )!;
    expect(r.exp).toBe(0);
    expect(r.focusSeconds).toBe(3);
    expect(salvageRecords([r]).records[0]).toMatchObject({
      focusSeconds: 3,
      exp: 0,
    });
  });
  it("后台超时封顶到计划终点，休息按截止时间，重复结算使用同一ID", () => {
    const s = createFocusSession("阅读", 25, undefined, at),
      done = finishFocus(s, at + 2000000);
    expect(done.completedAt).toBe(at + 1500000);
    expect(restSeconds(done, at + 1560000)).toBe(240);
    expect(restSeconds(done, at + 2000000)).toBe(0);
    const r = focusRecord(done, true, at + 2000000)!;
    expect(r.exp).toBe(250);
    expect(r.focusSeconds).toBe(1500);
    expect(focusRecord(done, true, at + 3000000)!.id).toBe(r.id);
  });
  it("正式版忽略快进参数、旧调试与快进记录，不修改真实历史经验", () => {
    expect(createFocusSession("数学", 25, undefined, at, true).durationMs).toBe(
      1500000,
    );
    const real = {
      id: "old",
      type: "learn",
      date: "2026-11-13",
      timestamp: at,
      words: 10,
      exp: 100,
    } as TrainRecord;
    const rows = [
      real,
      { ...real, id: "dbg_old", exp: 900, words: 90 },
      { ...real, id: "jump-old", exp: 1000, words: 100 },
    ];
    expect(sumExp(rows)).toBe(100);
    const imported = parseSaveFile({
      ...buildSaveFile(rows),
      summary: { exp: 2000, learnWords: 200 },
    });
    expect(imported.ok).toBe(true);
    if (imported.ok) expect(imported.records).toHaveLength(3);
  });
  it("新记录跨日时长拆分，完整轮归结束当天，旧数据保留原日期", () => {
    const r = focusRecord(
      createFocusSession("数学", 5, undefined, at),
      true,
      at + 300000,
    )!;
    const map = focusSecondsByDate([r]);
    expect(map.get("2026-11-13")).toBe(10);
    expect(map.get("2026-11-14")).toBe(290);
    expect(completedOnDate([r], "2026-11-14")).toBe(1);
    const legacy = { ...r, id: "old" };
    delete legacy.focusSeconds;
    delete legacy.focusSegments;
    delete legacy.focusCompleted;
    delete legacy.endedAt;
    legacy.date = "2026-11-10";
    expect(focusSecondsByDate([legacy]).get("2026-11-10")).toBe(300);
  });
  it("中途收功计入统计与目标，且不能算完整轮", () => {
    const r = focusRecord(
      createFocusSession("英语", 25, undefined, at),
      false,
      at + 120000,
    )!;
    const f = focusSummary([r], "2026-11-14");
    expect(f.totalMinutes).toBe(2);
    expect(f.totalSessions).toBe(0);
    expect(f.todayMinutes).toBeCloseTo(110 / 60);
    expect(
      goalProgress([r], { kind: "minutes", target: 1 }, "2026-11-14").done,
    ).toBe(true);
    expect(
      goalProgress([r], { kind: "sessions", target: 1 }, "2026-11-14").done,
    ).toBe(false);
  });
});
describe("学习设置、完整备份与成长", () => {
  it("分类改名和归档后不改原记录，按ID/别名汇总，设置合并可交换", () => {
    const a = defaultStudySettings(),
      b = defaultStudySettings();
    const vocabularyIndex = b.categories.findIndex(c => c.id === "cat_default");
    b.categories[vocabularyIndex] = {
      ...b.categories[vocabularyIndex]!,
      name: "词汇",
      aliases: ["背单词"],
      archived: true,
      updatedAt: 2,
    };
    b.dailyGoal = { kind: "sessions", target: 2, updatedAt: 3 };
    const result = mergeStudySettings(a, b);
    expect(result).toEqual(mergeStudySettings(b, a));
    expect(result.dailyGoal.kind).toBe("sessions");
    const r = focusRecord(
      createFocusSession("背单词", 5, "cat_default", at),
      true,
      at + 300000,
    )!;
    expect(categoryFor(r, result)?.name).toBe("词汇");
    expect(r.label).toBe("背单词");
    expect(focusSummary([r], "2026-11-14", result).categories[0]!.label).toBe(
      "词汇",
    );
  });
  it("本地存档与云端往返保留分类、每日目标、计划和时段", () => {
    const s = defaultStudySettings();
    s.dailyGoal = { kind: "minutes", target: 60, updatedAt: 1 };
    s.plan = {
      id: "p",
      title: "三十天复习",
      startDate: "2026-11-13",
      endDate: "2026-12-12",
      kind: "minutes",
      dailyTarget: 45,
      updatedAt: 1,
    };
    s.planUpdatedAt = 1;
    const r = focusRecord(
      createFocusSession("英语", 25, undefined, at),
      true,
      at + 1500000,
    )!;
    const store = storage();
    saveStudySettings(s, store);
    saveToStorage([r], store);
    expect(loadFromStorage(store).records).toEqual([r]);
    const raw = { ...buildSaveFile([r]), settings: s };
    const parsed = parseSaveFile(raw);
    expect(parsed.ok && parsed.settings).toEqual(s);
    const doc = docFromRecords(
      [r],
      { epoch: 1, epochAt: 0, device: "a", settings: s },
      at,
    );
    expect(normalizeDoc(doc).doc.settings).toEqual(s);
    expect(mergeDocs(doc, { ...doc, records: [] }).records).toEqual([r]);
    expect(loadStudySettings(store)).toEqual(s);
  });
  it("计划只统计期限内的数据，进度自动累计；删除计划不会被旧设备复活", () => {
    const s = defaultStudySettings();
    s.plan = {
      id: "p",
      title: "两天读书",
      startDate: "2026-11-13",
      endDate: "2026-11-14",
      kind: "minutes",
      dailyTarget: 5,
      updatedAt: 1,
    };
    s.planUpdatedAt = 1;
    const r = focusRecord(
      createFocusSession(
        "阅读",
        5,
        undefined,
        new Date(2026, 10, 14, 10).getTime(),
      ),
      true,
      new Date(2026, 10, 14, 10, 5).getTime(),
    )!;
    const p = planProgress([r], s.plan, "2026-11-14");
    expect(p).toMatchObject({
      total: 5,
      target: 10,
      achievedDays: 1,
      days: 2,
      done: false,
    });
    expect(
      mergeStudySettings(s, { ...s, plan: null, planUpdatedAt: 2 }).plan,
    ).toBeNull();
  });
  it("突破日期和阶段耗时从真实记录重算，调试不会制造成就", () => {
    const start = new Date(2026, 10, 1, 10).getTime();
    const rows = Array.from({ length: 8 }, (_, i) =>
      focusRecord(
        createFocusSession("数学", 25, "math", start + i * 86400000),
        true,
        start + i * 86400000 + 1500000,
      )!,
    );
    const journey = cultivationJourney(rows);
    expect(journey[0]!.name).toBe("斗者");
    expect(journey[0]!.enteredAt).toBe(rows[7]!.endedAt);
    expect(journey[0]!.daysSpent).toBeCloseTo(7 + 25 / 1440);
    expect(
      studyAchievements(rows).find((a) => a.id === "seven-days")!.done,
    ).toBe(true);
    expect(
      studyAchievements(rows.map((r) => ({ ...r, testOnly: true }))).some(
        (a) => a.done,
      ),
    ).toBe(false);
    expect(computeTotals(rows).focusMinutes).toBe(200);
  });
});

it("整份恢复不被旧设置反向覆盖，换代后结束的专注仍保留", () => {
  const old = defaultStudySettings();
  old.dailyGoal = { kind: "minutes", target: 90, updatedAt: 50 };
  const restored = defaultStudySettings();
  restored.dailyGoal = { kind: "sessions", target: 2, updatedAt: 10 };
  const r = focusRecord(
    createFocusSession("阅读", 5, undefined, at),
    true,
    at + 300000,
  )!;
  const a = docFromRecords(
    [],
    { epoch: 2, epochAt: at + 10000, device: "a", settings: restored },
    at + 10000,
  );
  const b = docFromRecords(
    [r],
    { epoch: 1, epochAt: 0, device: "b", settings: old },
    at + 300000,
  );
  expect(mergeDocs(a, b).settings!.dailyGoal.target).toBe(2);
  expect(mergeDocs(a, b).records).toEqual([r]);
});
