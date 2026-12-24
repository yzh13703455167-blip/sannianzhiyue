/**
 * 经验记录：本工具的进度唯一真相来源。
 * 所有经验、境界、统计都由记录集合推导，任何界面都不会直接改写经验值。
 *
 * 两条修炼线（板块）共用同一份经验与境界：
 *  - 英语：背单词，按「词」计
 *  - 体修：徒手训练，按「次」计
 * 记录结构完全相同，只是 type 不同、每个单位对应的经验不同。
 */

/** 番茄钟：每分钟多少经验（1 分钟 ≈ 10 EXP） */
export const FOCUS_EXP_PER_MINUTE = 10;
/** 番茄钟时长范围（分钟） */
export const FOCUS_MIN_MINUTES = 5;
export const FOCUS_MAX_MINUTES = 180;
/** 今日修炼目标（分钟） */
export const DAILY_FOCUS_GOAL = 120;
/** 休息时长（秒） */
export const BREAK_SECONDS = 300;

/**
 * 中途收功时的经验：每 6 秒 1 点（1 分钟 = 10 点），不足 6 秒的部分直接舍去。
 * 例：5 秒 → 0；6~11 秒 → 1；12~17 秒 → 2。
 */
export function expForElapsedSeconds(seconds: number): number {
  const s = Math.max(0, Math.floor(seconds));
  return Math.floor(s / 6);
}

export type ActionType =
  | "learn"
  | "review"
  | "pullup"
  | "pushup"
  | "pushup2"
  | "crunch"
  | "crunch2"
  | "curl"
  | "clap"
  | "twist"
  | "grip"
  | "armbar"
  | "listenExam"
  | "listenDrill"
  | "pomodoro"
  | "custom";

/** 修炼板块 */
export type Board = "english" | "body";

/**
 * 体修动作。
 * pushup / crunch 是旧版（16 个 32 EXP、24 个 24 EXP），保留用于历史记录；
 * 新版按钮使用 pushup2 / crunch2，所以老记录的 experience 不会被追溯改写。
 */
export type BodyActionType =
  | "pullup"
  | "pushup"
  | "pushup2"
  | "crunch"
  | "crunch2"
  | "curl"
  | "clap"
  | "twist"
  | "grip"
  | "armbar";

export interface ActionMeta {
  type: ActionType;
  board: Board;
  /** 操作名，例如「学习」「引体向上」 */
  label: string;
  /** 说明文案 */
  caption: string;
  /** 记录里的 words 字段代表什么单位 */
  unit: "词" | "次";
  /** 体修：一组包含多少个（英语动作没有这个字段） */
  setSize?: number;
  /**
   * 每一个单位对应的经验值。
   *
   * 英语：学习 1 词 = 10 EXP，复习 1 词 = 3 EXP，
   *       于是 10 词自然是 100 / 30 EXP，与历史记录完全一致。
   * 体修：每个动作的「一组次数 → 经验」都是线性的：
   *       引体向上 8 个 = 40 EXP（5/个）
   *       俯卧撑 16 个 = 48 EXP（3/个）
   *       卷腹 16 个 = 32 EXP（2/个）
   *       二头弯举 12 个 = 48 EXP（4/个）
   *       胯下击掌 50 个 = 100 EXP（2/个）
   *       俄罗斯转体 25 个 = 50 EXP（2/个）
   *       握力器 10 秒 = 20 EXP（2/秒）
   *       臂力棒 12 个 = 36 EXP（3/个）
   */
  expPerWord: number;
}

export const ACTIONS: Record<ActionType, ActionMeta> = {
  learn: {
    type: "learn",
    board: "english",
    label: "学习",
    caption: "在不背单词学完的新词",
    unit: "词",
    expPerWord: 10,
  },
  review: {
    type: "review",
    board: "english",
    label: "复习",
    caption: "在不背单词复习的旧词",
    unit: "词",
    expPerWord: 3,
  },
  pullup: {
    type: "pullup",
    board: "body",
    label: "引体向上",
    caption: "8 个一组",
    unit: "次",
    setSize: 8,
    expPerWord: 5,
  },
  // 旧版俯卧撑：16 个 32 EXP。只用于兼容历史记录，不再出现在按钮里。
  pushup: {
    type: "pushup",
    board: "body",
    label: "俯卧撑",
    caption: "16 个一组（旧）",
    unit: "次",
    setSize: 16,
    expPerWord: 2,
  },
  pushup2: {
    type: "pushup2",
    board: "body",
    label: "俯卧撑",
    caption: "16 个一组",
    unit: "次",
    setSize: 16,
    expPerWord: 3,
  },
  // 旧版卷腹：24 次 24 EXP。
  crunch: {
    type: "crunch",
    board: "body",
    label: "卷腹",
    caption: "24 次一组（旧）",
    unit: "次",
    setSize: 24,
    expPerWord: 1,
  },
  crunch2: {
    type: "crunch2",
    board: "body",
    label: "卷腹",
    caption: "16 次一组",
    unit: "次",
    setSize: 16,
    expPerWord: 2,
  },
  curl: {
    type: "curl",
    board: "body",
    label: "二头弯举",
    caption: "12 个一组",
    unit: "次",
    setSize: 12,
    expPerWord: 4,
  },
  clap: {
    type: "clap",
    board: "body",
    label: "胯下击掌",
    caption: "50 个一组",
    unit: "次",
    setSize: 50,
    expPerWord: 2,
  },
  twist: {
    type: "twist",
    board: "body",
    label: "俄罗斯转体",
    caption: "25 次一组",
    unit: "次",
    setSize: 25,
    expPerWord: 2,
  },
  grip: {
    type: "grip",
    board: "body",
    label: "握力器",
    caption: "10 秒一组",
    unit: "次",
    setSize: 10,
    expPerWord: 2,
  },
  // 听力两项：一次一套原题 / 一次练习，按「次」计
  listenExam: {
    type: "listenExam",
    board: "english",
    label: "六级听力原题",
    caption: "一套听力原题",
    unit: "次",
    setSize: 1,
    expPerWord: 300,
  },
  // 自定义项目：名称与每次经验都存在记录里，这里只做兜底
  custom: {
    type: "custom",
    board: "english",
    label: "自定义",
    caption: "自定义项目",
    unit: "次",
    setSize: 1,
    expPerWord: 1,
  },
  listenDrill: {
    type: "listenDrill",
    board: "english",
    label: "听力练习",
    caption: "精听 / 泛听一次",
    unit: "次",
    setSize: 1,
    expPerWord: 100,
  },
  // 番茄钟：一次专注 30 分钟，30 × 10 EXP = 300
  pomodoro: {
    type: "pomodoro",
    board: "english",
    label: "番茄钟",
    caption: "30 分钟专注",
    unit: "次",
    setSize: 1,
    expPerWord: 300,
  },
  armbar: {
    type: "armbar",
    board: "body",
    label: "臂力棒",
    caption: "12 个一组",
    unit: "次",
    setSize: 12,
    expPerWord: 3,
  },
};

export const ACTION_TYPES: ActionType[] = [
  "learn",
  "review",
  "pullup",
  "pushup",
  "pushup2",
  "crunch",
  "crunch2",
  "curl",
  "clap",
  "twist",
  "grip",
  "armbar",
  "listenExam",
  "listenDrill",
  "pomodoro",
  "custom",
];
export const ENGLISH_ACTION_TYPES: ActionType[] = [
  "learn",
  "review",
  "listenExam",
  "listenDrill",
  "pomodoro",
];
export const BODY_ACTION_TYPES: BodyActionType[] = [
  "pullup",
  "pushup",
  "pushup2",
  "crunch",
  "crunch2",
  "curl",
  "clap",
  "twist",
  "grip",
  "armbar",
];

/** 每日新词目标 */
export const DAILY_LEARN_GOAL = 50;

/** 单条记录允许的最大单位数，防止异常数据把统计撑爆 */
export const MAX_RECORD_WORDS = 10_000;

/** 首页按钮定义 */
export interface ActionButtonSpec {
  /** 稳定 id，用于冷却判定与动画 key */
  id: string;
  type: ActionType;
  /** 一次点击记录的单位数（词 / 次） */
  words: number;
  label: string;
  caption: string;
  /** primary = 大按钮；compact = 小按钮；exercise = 体修的 2×2 卡片 */
  size: "primary" | "compact" | "exercise";
}

export const ACTION_BUTTONS: ActionButtonSpec[] = [
  {
    id: "learn-10",
    type: "learn",
    words: 10,
    label: "学习十词",
    caption: "在不背单词学完 10 个新词",
    size: "primary",
  },
  {
    id: "review-10",
    type: "review",
    words: 10,
    label: "复习十词",
    caption: "在不背单词复习 10 个旧词",
    size: "primary",
  },
  {
    id: "learn-1",
    type: "learn",
    words: 1,
    label: "学习一词",
    caption: "学完 1 个新词",
    size: "compact",
  },
  {
    id: "review-1",
    type: "review",
    words: 1,
    label: "复习一词",
    caption: "复习 1 个旧词",
    size: "compact",
  },
];

/** 体修：八组固定动作，次数与经验由用户指定 */
export const BODY_ACTION_BUTTONS: ActionButtonSpec[] = [
  {
    id: "pullup-8",
    type: "pullup",
    words: 8,
    label: "引体向上",
    caption: "8 个一组",
    size: "exercise",
  },
  {
    id: "pushup-16",
    type: "pushup2",
    words: 16,
    label: "俯卧撑",
    caption: "16 个一组",
    size: "exercise",
  },
  {
    id: "crunch-16",
    type: "crunch2",
    words: 16,
    label: "卷腹",
    caption: "16 次一组",
    size: "exercise",
  },
  {
    id: "curl-12",
    type: "curl",
    words: 12,
    label: "二头弯举",
    caption: "12 个一组",
    size: "exercise",
  },
  {
    id: "clap-50",
    type: "clap",
    words: 50,
    label: "胯下击掌",
    caption: "50 个一组",
    size: "exercise",
  },
  {
    id: "twist-25",
    type: "twist",
    words: 25,
    label: "俄罗斯转体",
    caption: "25 次一组",
    size: "exercise",
  },
  {
    id: "grip-10",
    type: "grip",
    words: 10,
    label: "握力器",
    caption: "10 秒一组",
    size: "exercise",
  },
  {
    id: "armbar-12",
    type: "armbar",
    words: 12,
    label: "臂力棒",
    caption: "12 个一组",
    size: "exercise",
  },
];

export const BOARD_LABEL: Record<Board, string> = {
  english: "学习",
  body: "体修",
};

export const BOARD_CAPTION: Record<Board, string> = {
  english: "背单词",
  body: "徒手训练",
};

export function buttonsForBoard(board: Board): ActionButtonSpec[] {
  return board === "body" ? BODY_ACTION_BUTTONS : ACTION_BUTTONS;
}

export interface TrainRecord {
  /** 唯一 id */
  id: string;
  /** 本地自然日 YYYY-MM-DD */
  date: string;
  /** 记录产生时刻（毫秒时间戳） */
  timestamp: number;
  type: ActionType;
  /** 单位数量，正整数：英语是词数，体修是次数 */
  words: number;
  /** 获得经验，必须等于 words × ACTIONS[type].expPerWord（自定义项目是 words × expPerWord） */
  exp: number;
  /** 仅自定义项目：显示名称 */
  label?: string;
  /** 仅自定义项目：每次（每组）多少经验 */
  expPerWord?: number;
  /** 仅自定义项目：单位文案 */
  unit?: string;
  /** 新版专注记录保留真实时长；旧记录继续按原单位读取。 */
  focusSeconds?: number;
  focusCompleted?: boolean;
  categoryId?: string;
  sessionId?: string;
  endedAt?: number;
  focusSegments?: Array<{ start: number; end: number }>;
  testOnly?: boolean;
}

export function isTestRecord(record: TrainRecord): boolean {
  return (
    record.id.startsWith("dbg_") ||
    record.id.startsWith("jump-") ||
    record.testOnly === true
  );
}

export function focusSecondsOf(record: TrainRecord): number {
  if (isTestRecord(record)) return 0;
  if (typeof record.focusSeconds === "number")
    return Math.max(0, record.focusSeconds);
  if (record.type === "custom" && record.unit === "分钟")
    return record.words * 60;
  // 老版中途记录仅剩经验，可恢复的时长是6秒粒度下限，展示时标明约数。
  if (
    record.type === "custom" &&
    record.unit === "点" &&
    record.label === "中途收功" &&
    record.id.startsWith("p_")
  )
    return record.exp * 6;
  return 0;
}

export function isCompletedFocus(record: TrainRecord): boolean {
  return (
    !isTestRecord(record) &&
    (record.focusCompleted ??
      (record.type === "custom" && record.unit === "分钟"))
  );
}

/** 存档、同步和抢救共用元数据校验，不改变历史经验。 */
export function focusFields(
  raw: Record<string, unknown>,
): { ok: true; fields: Partial<TrainRecord> } | { ok: false; error: string } {
  const fields: Partial<TrainRecord> = {};
  if (raw.focusSeconds !== undefined) {
    if (
      !Number.isInteger(raw.focusSeconds) ||
      (raw.focusSeconds as number) < 1 ||
      (raw.focusSeconds as number) > 86400
    )
      return { ok: false, error: "专注秒数非法" };
    fields.focusSeconds = raw.focusSeconds as number;
    if (raw.type !== undefined && raw.type !== "custom")
      return { ok: false, error: "专注记录类型非法" };
    if (
      raw.words !== undefined &&
      raw.expPerWord !== undefined &&
      (raw.words as number) * (raw.expPerWord as number) !==
        Math.floor(fields.focusSeconds / 6)
    )
      return { ok: false, error: "专注经验与每6秒1EXP不符" };
  }
  if (raw.focusCompleted !== undefined) {
    if (typeof raw.focusCompleted !== "boolean" || !fields.focusSeconds)
      return { ok: false, error: "专注完成标记非法" };
    fields.focusCompleted = raw.focusCompleted;
  }
  for (const key of ["categoryId", "sessionId"] as const)
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== "string" || !raw[key] || raw[key].length > 128)
        return { ok: false, error: "专注标识非法" };
      fields[key] = raw[key];
    }
  if (raw.endedAt !== undefined) {
    if (
      typeof raw.endedAt !== "number" ||
      !Number.isFinite(raw.endedAt) ||
      raw.endedAt < (raw.timestamp as number)
    )
      return { ok: false, error: "结束时间非法" };
    fields.endedAt = raw.endedAt;
  }
  if (raw.testOnly === true) fields.testOnly = true;
  if (raw.focusSegments !== undefined) {
    if (
      !Array.isArray(raw.focusSegments) ||
      raw.focusSegments.length > 1000 ||
      !fields.focusSeconds
    )
      return { ok: false, error: "专注时段非法" };
    const segments: Array<{ start: number; end: number }> = [];
    let end = 0,
      total = 0;
    for (const item of raw.focusSegments) {
      if (
        !item ||
        typeof item.start !== "number" ||
        typeof item.end !== "number" ||
        !Number.isFinite(item.start) ||
        !Number.isFinite(item.end) ||
        item.start < (raw.timestamp as number) ||
        item.start < end ||
        item.end <= item.start ||
        (fields.endedAt !== undefined && item.end > fields.endedAt)
      )
        return { ok: false, error: "专注时段重叠或时间非法" };
      segments.push({ start: item.start, end: item.end });
      total += item.end - item.start;
      end = item.end;
    }
    if (Math.abs(total / 1000 - fields.focusSeconds) > 1.01)
      return { ok: false, error: "专注时段与秒数不符" };
    fields.focusSegments = segments;
  }
  return { ok: true, fields };
}

/** 本地自然日 key（避免使用 toISOString 造成的时区偏移） */
export function localDateKey(input: Date | number = new Date()): string {
  const d = typeof input === "number" ? new Date(input) : input;
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
}

let seq = 0;
function createId(timestamp: number): string {
  seq = (seq + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${timestamp.toString(36)}-${seq.toString(36)}-${rand}`;
}

/** 按操作类型与单位数量计算应得经验 */
export function expFor(type: ActionType, words: number): number {
  return words * ACTIONS[type].expPerWord;
}

/**
 * 生成一条新记录（一次点击 = 一条独立记录）。
 * batches > 1 时表示「一次点击合并记账 N 次」，等价于连点 N 次，
 * 记录结构与经验规则完全不变。
 */
export function createRecord(
  type: ActionType,
  words: number,
  now: number = Date.now(),
  batches = 1,
): TrainRecord {
  const times = Number.isInteger(batches) && batches > 0 ? batches : 1;
  const totalWords = words * times;
  return {
    id: createId(now),
    date: localDateKey(now),
    timestamp: now,
    type,
    words: totalWords,
    exp: expFor(type, totalWords),
  };
}

/** 某个按钮在给定批次下的单位数与经验（供界面展示） */
export function buttonTotals(spec: ActionButtonSpec, batches = 1) {
  const times = Number.isInteger(batches) && batches > 0 ? batches : 1;
  const words = spec.words * times;
  return { words, exp: expFor(spec.type, words) };
}

export function isActionType(value: unknown): value is ActionType {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(ACTIONS, value)
  );
}

export function isBodyActionType(value: unknown): value is BodyActionType {
  return (
    value === "pullup" ||
    value === "pushup" ||
    value === "pushup2" ||
    value === "crunch" ||
    value === "crunch2" ||
    value === "curl" ||
    value === "clap" ||
    value === "twist" ||
    value === "grip" ||
    value === "armbar"
  );
}

/**
 * 一条体修记录算几组。
 * 正常一次点击 = 一组；测试版的「一次记 N 次」会把次数合并，所以用「次数 ÷ 每组数」还原。
 * 旧版卷腹一组 24 次，与新版每组 16 次对不上，这种情况按一组算，避免历史记录被算成半组。
 */
export function setsForRecord(record: {
  type: ActionType;
  words: number;
}): number {
  const size = ACTIONS[record.type].setSize;
  if (!size || size <= 0) return 0;
  if (record.words % size !== 0) return 1;
  return Math.max(1, Math.round(record.words / size));
}

/** 修炼项目：选择页里列出的一项（组数 / 次数） */
export interface ActivitySpec {
  id: string;
  type: ActionType;
  /** 一次记录多少单位（十词 = 10，一词 = 1，体修 = 每组个数，听力 = 1） */
  unitSize: number;
  label: string;
  caption: string;
  /** 选择页里显示的单位（组 / 词 / 次） */
  unit: "组" | "词" | "次";
  /** 一份（一组 / 一次）多少 EXP */
  exp: number;
  /** 额外的小标签，例如听力 */
  tag?: string;
}

/** 选择页用的完整清单：英语（含听力）+ 体修 */
export const ACTIVITIES: ActivitySpec[] = [
  {
    id: "learn-10",
    type: "learn",
    unitSize: 10,
    label: "学习十词",
    caption: "10 个新词",
    unit: "组",
    exp: 100,
  },
  {
    id: "review-10",
    type: "review",
    unitSize: 10,
    label: "复习十词",
    caption: "10 个旧词",
    unit: "组",
    exp: 30,
  },
  {
    id: "learn-1",
    type: "learn",
    unitSize: 1,
    label: "学习一词",
    caption: "1 个新词",
    unit: "词",
    exp: 10,
  },
  {
    id: "review-1",
    type: "review",
    unitSize: 1,
    label: "复习一词",
    caption: "1 个旧词",
    unit: "词",
    exp: 3,
  },
  {
    id: "pomodoro-30",
    type: "pomodoro",
    unitSize: 1,
    label: "番茄钟",
    caption: "30 分钟专注",
    unit: "次",
    exp: 300,
    tag: "专注",
  },
  {
    id: "listen-exam",
    type: "listenExam",
    unitSize: 1,
    label: "六级听力原题",
    caption: "一套原题",
    unit: "次",
    exp: 300,
    tag: "听力",
  },
  {
    id: "listen-drill",
    type: "listenDrill",
    unitSize: 1,
    label: "听力练习",
    caption: "精听 / 泛听",
    unit: "次",
    exp: 100,
    tag: "听力",
  },
  ...BODY_ACTION_BUTTONS.map((b) => ({
    id: b.id,
    type: b.type,
    unitSize: ACTIONS[b.type].setSize ?? b.words,
    label: b.label,
    caption: b.caption,
    unit: "组" as const,
    exp: expFor(b.type, b.words),
  })),
];

/** 一条记录展示成「几组 / 几次」 */
export interface EntryMeta {
  label: string;
  unit: "组" | "词" | "次";
  unitSize: number;
  count: number;
  caption: string;
}

/** 一条记录的经验：自定义项目按记录自带的每次经验算 */
export function expForRecord(
  record: { type: ActionType; expPerWord?: number },
  words: number,
): number {
  if (record.type === "custom")
    return Math.max(0, words) * (record.expPerWord ?? 1);
  return expFor(record.type, words);
}

export function entryMeta(record: {
  type: ActionType;
  words: number;
  label?: string;
  expPerWord?: number;
  unit?: string;
}): EntryMeta {
  if (record.type === "custom") {
    return {
      label: record.label || "自定义",
      unit: (record.unit as EntryMeta["unit"]) || "次",
      unitSize: 1,
      count: record.words,
      caption: `每次 ${record.expPerWord ?? 1} EXP`,
    };
  }
  if (record.type === "learn" || record.type === "review") {
    const isTen = record.words >= 10 && record.words % 10 === 0;
    const noun = record.type === "learn" ? "新词" : "旧词";
    return {
      label: ACTIONS[record.type].label + (isTen ? "十词" : "一词"),
      unit: isTen ? "组" : "词",
      unitSize: isTen ? 10 : 1,
      count: isTen ? record.words / 10 : record.words,
      caption: isTen ? `10 个${noun}` : `1 个${noun}`,
    };
  }
  if (record.type === "pomodoro") {
    return {
      label: ACTIONS.pomodoro.label,
      unit: "次",
      unitSize: 1,
      count: record.words,
      caption: ACTIONS.pomodoro.caption,
    };
  }
  if (record.type === "listenExam" || record.type === "listenDrill") {
    return {
      label: ACTIONS[record.type].label,
      unit: "次",
      unitSize: 1,
      count: record.words,
      caption: ACTIONS[record.type].caption,
    };
  }
  const size = ACTIONS[record.type].setSize ?? 1;
  return {
    label: ACTIONS[record.type].label,
    unit: "组",
    unitSize: size,
    count: Math.max(1, Math.round(record.words / size)),
    caption: ACTIONS[record.type].caption,
  };
}

/** 记录归属哪个分组：英语（含听力） / 体修 / 自定义 */
export function entryGroup(record: {
  type: ActionType;
}): "english" | "body" | "custom" {
  if (record.type === "custom") return "custom";
  return ACTIONS[record.type].board;
}
