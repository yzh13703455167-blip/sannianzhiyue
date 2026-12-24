import {
  STORAGE_KEY,
  SNAPSHOT_STORAGE_KEY,
  LAST_EXPORT_KEY,
} from "../config/variant";
import { STUDY_SETTINGS_KEY } from "./studySettings";
import { FOCUS_SESSION_KEY } from "./focusSession";
import { loadCloudConfig, type CloudConfig } from "./cloud/local";
import { parseSaveFile } from "./storage";
import type { TrainRecord } from "./records";
const keys = [
  STORAGE_KEY,
  STUDY_SETTINGS_KEY,
  FOCUS_SESSION_KEY,
  SNAPSHOT_STORAGE_KEY,
  LAST_EXPORT_KEY,
];
interface Workspace {
  values: Record<string, string | null>;
  epoch: number;
  epochAt: number;
  lastRevision: number;
}
const cacheKey = (vaultId: string | null) =>
  `${STORAGE_KEY}/workspace/${vaultId ?? "guest"}`;
function capture(storage: Storage, config: CloudConfig | null): Workspace {
  return {
    values: Object.fromEntries(keys.map((key) => [key, storage.getItem(key)])),
    epoch: config?.epoch ?? 1,
    epochAt: config?.epochAt ?? 0,
    lastRevision: config?.lastRevision ?? 0,
  };
}
export function switchAccountWorkspace(
  target: string | null,
  registration = false,
  storage: Storage = window.localStorage,
): {
  records: TrainRecord[];
  epoch: number;
  epochAt: number;
  lastRevision: number;
  cached: boolean;
} {
  const current = loadCloudConfig(storage),
    currentId = current?.kind === "account" ? current.vaultId : null;
  const snapshot = capture(storage, current);
  let cached: Workspace | null = null;
  if (currentId === target)
    return { ...snapshot, records: recordsFrom(snapshot), cached: true };
  // Write before clearing any active data. A quota failure aborts the switch.
  try {
    storage.setItem(cacheKey(currentId), JSON.stringify(snapshot));
    const raw = storage.getItem(cacheKey(target));
    if (raw) cached = JSON.parse(raw) as Workspace;
  } catch {
    throw new Error("本机存储空间不足，请先导出存档再切换账号");
  }
  if (registration && currentId === null) {
    return { ...snapshot, records: recordsFrom(snapshot), cached: true };
  }
  try {
    for (const key of keys) {
      const value = cached?.values?.[key];
      if (typeof value === "string") storage.setItem(key, value);
      else storage.removeItem(key);
    }
  } catch {
    for (const key of keys) {
      try {
        const value = snapshot.values[key];
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);
      } catch {}
    }
    throw new Error("本机存储空间不足，已保留当前账号副本，请先导出存档");
  }
  return {
    records: cached ? recordsFrom(cached) : [],
    epoch: cached?.epoch ?? 1,
    epochAt: cached?.epochAt ?? 0,
    lastRevision: cached?.lastRevision ?? 0,
    cached: !!cached,
  };
}
function recordsFrom(workspace: Workspace): TrainRecord[] {
  try {
    const raw = workspace.values[STORAGE_KEY];
    if (!raw) return [];
    const result = parseSaveFile(JSON.parse(raw));
    return result.ok ? result.records : [];
  } catch {
    return [];
  }
}
