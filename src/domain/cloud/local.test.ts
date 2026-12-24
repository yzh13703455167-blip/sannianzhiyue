import { describe, expect, it } from 'vitest';
import { STORAGE_KEY } from '../../config/variant';
import {
  CLOUD_CONFIG_KEY,
  hasLocalSave,
  isCloudConfig,
  loadCloudConfig,
  saveCloudConfig,
  type CloudConfig,
} from './local';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

function sampleConfig(): CloudConfig {
  return {
    version: 1,
    url: 'https://demo.supabase.co',
    anonKey: 'x'.repeat(40),
    vaultId: 'a'.repeat(40),
    keyCheck: 'b'.repeat(40),
    secret: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
    deviceId: 'dev-1',
    deviceName: 'iPhone',
    epoch: 2,
    epochAt: 1_700_000_000_000,
    lastRevision: 7,
    lastSyncedAt: 1_700_000_000_500,
    createdAt: 1_700_000_000_000,
  };
}

describe('云端配置持久化', () => {
  it('保存后可原样读回', () => {
    const storage = new MemoryStorage();
    const config = sampleConfig();
    expect(saveCloudConfig(config, storage)).toBe(true);
    expect(loadCloudConfig(storage)).toEqual(config);
  });

  it('拒绝缺字段或类型错误的配置', () => {
    const storage = new MemoryStorage();
    storage.setItem(CLOUD_CONFIG_KEY, JSON.stringify({ version: 1, url: 'https://x' }));
    expect(loadCloudConfig(storage)).toBeNull();

    storage.setItem(CLOUD_CONFIG_KEY, 'not json');
    expect(loadCloudConfig(storage)).toBeNull();
  });

  it('isCloudConfig 检查关键字段', () => {
    expect(isCloudConfig(sampleConfig())).toBe(true);
    expect(isCloudConfig({ ...sampleConfig(), secret: '' })).toBe(false);
    expect(isCloudConfig({ ...sampleConfig(), lastRevision: Number.NaN })).toBe(false);
    expect(isCloudConfig(null)).toBe(false);
  });
});

describe('hasLocalSave', () => {
  it('区分「从没存过」与「存了空进度」', () => {
    const storage = new MemoryStorage();
    expect(hasLocalSave(storage)).toBe(false);
    storage.setItem(STORAGE_KEY, JSON.stringify({ records: [] }));
    expect(hasLocalSave(storage)).toBe(true);
  });
});
