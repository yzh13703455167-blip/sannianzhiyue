import { STORAGE_KEY } from '../config/variant';
import { ACTIVITIES } from './records';

/** 自定义修炼项目：名称 + 每次经验（单位固定为「次」） */
export interface CustomActivity {
  id: string;
  name: string;
  exp: number;
  /** 归属分类：custom / english / body / scenario:<id> */
  cat: string;
}

/** 自定义情景：把已有项目挑一部分组成一个场景 */
export interface Scenario {
  id: string;
  name: string;
  items: string[];
}

export interface CustomStore {
  activities: CustomActivity[];
  scenarios: Scenario[];
  /**
   * 被删掉的预设 id。
   * 「删除预设」只是不再显示，不碰任何历史记录；在「管理」里可以随时恢复。
   */
  hidden: string[];
  /**
   * 这台设备「认识」哪些预设。
   * null / undefined = 全部预设（老设备，行为与以前完全一致）；
   * 数组 = 只认这些 id（新设备只认番茄钟，其它预设根本不存在，管理里也看不到）。
   */
  availablePresets?: string[] | null;
  /** 这台设备是不是「新设备」（首次打开时没有存档）——用于自愈误放开的状态 */
  newDevice?: boolean;
}

const KEY = `${STORAGE_KEY}/custom`;

/** 预设清单 id（顺序与选择页一致） */
export const PRESET_IDS = ACTIVITIES.map((a) => a.id);

/** 新设备默认只保留的预设：番茄钟 */
export const NEW_DEVICE_PRESETS = ['pomodoro-30'];

/** 新设备：除了番茄钟，其余预设一律视为「已删除」 */
export function newDeviceHidden(): string[] {
  return PRESET_IDS.filter((id) => !NEW_DEVICE_PRESETS.includes(id));
}

function parseStore(raw: string | null): { store: CustomStore; hasHidden: boolean } {
  const empty: CustomStore = { activities: [], scenarios: [], hidden: [] };
  if (!raw) return { store: empty, hasHidden: false };

  try {
    const parsed = JSON.parse(raw) as Partial<CustomStore>;
    const activities = Array.isArray(parsed.activities)
      ? parsed.activities
          .filter((a): a is CustomActivity => !!a && typeof a.id === 'string' && typeof a.name === 'string')
          .map((a) => ({
            id: a.id,
            name: a.name,
            exp: Math.max(1, Math.round(a.exp) || 1),
            cat: a.cat || 'custom',
          }))
      : [];
    const scenarios = Array.isArray(parsed.scenarios)
      ? parsed.scenarios
          .filter((s): s is Scenario => !!s && typeof s.id === 'string' && typeof s.name === 'string')
          .map((s) => ({
            id: s.id,
            name: s.name,
            items: Array.isArray(s.items) ? s.items.filter((i) => typeof i === 'string') : [],
          }))
      : [];
    const hasHidden = Array.isArray(parsed.hidden);
    const hidden = hasHidden
      ? (parsed.hidden as unknown[]).filter((id): id is string => typeof id === 'string')
      : [];

    const availablePresets = Array.isArray(parsed.availablePresets)
      ? (parsed.availablePresets as unknown[]).filter((id): id is string => typeof id === 'string')
      : null;
    const newDevice = parsed.newDevice === true;
    return { store: { activities, scenarios, hidden, availablePresets, newDevice }, hasHidden };
  } catch {
    return { store: empty, hasHidden: false };
  }
}

function savedRecords(): Array<{ type?: unknown }> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { records?: Array<{ type?: unknown }> };
    return Array.isArray(parsed.records) ? parsed.records : [];
  } catch {
    return [];
  }
}

/** 存档里是否出现了「这台设备压根没有的预设」记录（学习 / 复习 / 听力 / 体修） */
function hasForeignPresetRecord(allowedTypes: Set<string>): boolean {
  return savedRecords().some((record) => {
    if (!record || typeof record.type !== 'string') return false;
    if (record.type === 'custom') return false;
    return !allowedTypes.has(record.type);
  });
}

export function loadCustom(): CustomStore {
  try {
    return parseStore(localStorage.getItem(KEY)).store;
  } catch {
    return { activities: [], scenarios: [], hidden: [] };
  }
}

export function saveCustom(store: CustomStore) {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* 配额问题忽略 */
  }
}

/**
 * 首次运行时决定「默认删掉哪些预设」，并把它写进本地配置。
 *
 * - 老用户（本地已经有存档）：一项都不删，界面和你之前看到的一模一样；
 * - 新设备：只留番茄钟，体修与其他预设都算「已删除」，可在「管理」里恢复。
 *
 * 只判定一次并持久化，所以新设备记了几条记录之后不会突然把预设变回来。
 */
export function ensureCustomDefaults(existingUser: boolean): CustomStore {
  const initial = existingUser ? [] : newDeviceHidden();
  try {
    const { store, hasHidden } = parseStore(localStorage.getItem(KEY));
    if (hasHidden) {
      // 自愈：新设备曾被误判成「恢复了一份存档」而把预设全放开，
      // 这里收回去。真的恢复过存档（存档里有本机没有的预设记录）就不动。
      if (store.newDevice && !Array.isArray(store.availablePresets)) {
        const allowed = new Set<string>([
          ...ACTIVITIES.filter((activity) => NEW_DEVICE_PRESETS.includes(activity.id)).map(
            (activity) => activity.type,
          ),
          'custom',
        ]);
        if (!hasForeignPresetRecord(allowed)) {
          const fixed: CustomStore = {
            ...store,
            availablePresets: [...NEW_DEVICE_PRESETS],
            hidden: newDeviceHidden(),
          };
          saveCustom(fixed);
          return fixed;
        }
      }
      return store;
    }
    const next: CustomStore = {
      ...store,
      hidden: initial,
      availablePresets: existingUser ? null : [...NEW_DEVICE_PRESETS],
      newDevice: !existingUser,
    };
    saveCustom(next);
    return next;
  } catch {
    return { activities: [], scenarios: [], hidden: initial };
  }
}

/**
 * 新设备「只留番茄钟」是一次性默认值：一旦这台设备上出现了真实存档
 * （云端恢复、导入备份、本地镜像恢复），就把预设全部放回来。
 *
 * 判断依据是存档里存在番茄钟以外的记录 —— 朋友自己点出来的记录只可能是
 * 番茄钟或自定义项目，不会误触发。
 */
export function upgradePresetDefaults(): CustomStore | null {
  try {
    const { store, hasHidden } = parseStore(localStorage.getItem(KEY));
    if (!hasHidden || !Array.isArray(store.availablePresets)) return null;

    // 这台设备能自己造出来的记录只有两类：番茄钟、自定义项目。
    // 只有出现「本机压根没有的预设」记录（学习/复习/听力/体修），才说明是
    // 从云端恢复或导入了别人的存档，这时候才把全部预设放回来。
    const allowedTypes = new Set<string>(
      ACTIVITIES.filter((activity) => store.availablePresets?.includes(activity.id)).map(
        (activity) => activity.type,
      ),
    );
    if (!hasForeignPresetRecord(allowedTypes)) return null;

    const next: CustomStore = { ...store, hidden: [], availablePresets: null, newDevice: false };
    saveCustom(next);
    return next;
  } catch {
    return null;
  }
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export const CUSTOM_CAT = 'custom';
export const scenarioCat = (id: string) => `scenario:${id}`;
