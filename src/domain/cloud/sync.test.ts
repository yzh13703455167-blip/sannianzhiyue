import { beforeAll, describe, expect, it } from 'vitest';
import type { TrainRecord } from '../records';
import { decryptJson, deriveContentKey, encryptJson, keyCheckFor, vaultIdFor, type Encoding } from './crypto';
import { docFromRecords, normalizeDoc, type CloudDoc } from './doc';
import { CloudError, type CloudRow, type PushArgs, type PushStatus } from './supabase';
import { fetchCloudDoc, syncOnce, type CloudStore } from './sync';

const APP = 'realm-vocab-trainer';
const KEY_TEXT = 'ABCD-EFGH-JKLM-NPQR-STUV-WXYZ';
const BASE = 1_700_000_000_000;

function rec(id: string, ts: number, type: 'learn' | 'review' = 'learn'): TrainRecord {
  const words = 10;
  return {
    id,
    date: '2026-10-18',
    timestamp: ts,
    type,
    words,
    exp: words * (type === 'learn' ? 10 : 3),
  };
}

/** 内存版云端：加密存储、revision 乐观锁，行为与 Supabase 函数一致 */
class MemoryStore implements CloudStore {
  doc: CloudDoc | null = null;
  revision = 0;
  pushes = 0;
  beforePush?: () => void;
  keyCheck = '';

  constructor(private key: CryptoKey) {}

  async pull(): Promise<CloudRow | null> {
    return this.doc ? this.snapshot() : null;
  }

  async push(args: PushArgs): Promise<{ status: PushStatus; row: CloudRow | null }> {
    this.pushes += 1;
    if (this.beforePush) {
      const hook = this.beforePush;
      this.beforePush = undefined;
      hook();
    }
    if (!this.doc) {
      if (args.baseRevision !== 0) return { status: 'conflict', row: await this.snapshot() };
      this.doc = await this.decode(args);
      this.revision = 1;
      return { status: 'created', row: await this.snapshot() };
    }
    if (args.baseRevision !== this.revision) {
      return { status: 'conflict', row: await this.snapshot() };
    }
    this.doc = await this.decode(args);
    this.revision += 1;
    return { status: 'updated', row: await this.snapshot() };
  }

  async snapshot(): Promise<CloudRow> {
    const blob = await encryptJson(this.doc, this.key);
    return {
      vault_id: 'vault',
      revision: this.revision || 1,
      device: 'memory',
      updated_at: new Date(BASE).toISOString(),
      client_updated_at: BASE,
      iv: blob.iv,
      ciphertext: blob.ciphertext,
      encoding: blob.encoding,
      key_check: this.keyCheck || keyCheck,
      size_bytes: blob.ciphertext.length,
    };
  }

  /** 模拟另一台设备抢先写入 */
  inject(extra: CloudDoc) {
    this.doc = extra;
    this.revision += 1;
  }

  private async decode(args: PushArgs): Promise<CloudDoc> {
    const raw = await decryptJson(
      { iv: args.iv, ciphertext: args.ciphertext, encoding: args.encoding as Encoding },
      this.key,
    );
    return normalizeDoc(raw).doc;
  }
}

let key: CryptoKey;
let vaultId: string;
let keyCheck: string;

beforeAll(async () => {
  vaultId = await vaultIdFor(KEY_TEXT, APP);
  keyCheck = await keyCheckFor(KEY_TEXT, APP);
  key = await deriveContentKey(KEY_TEXT, vaultId);
});

function localDoc(records: TrainRecord[], epoch = 1, epochAt = BASE): CloudDoc {
  return docFromRecords(records, { epoch, epochAt, device: 'dev-local' });
}

function sync(store: CloudStore, local: CloudDoc, baseRevision = 0) {
  return syncOnce({
    api: store,
    vaultId,
    app: APP,
    keyCheck,
    key,
    localDoc: local,
    baseRevision,
    device: 'dev-local',
  });
}

describe('syncOnce', () => {
  it('云端为空时创建，记录完整落库', async () => {
    const store = new MemoryStore(key);
    const out = await sync(store, localDoc([rec('a', BASE + 1), rec('b', BASE + 2)]));

    expect(out.pushed).toBe(true);
    expect(out.revision).toBe(1);
    expect(out.totalRemote).toBe(0);
    expect(store.doc?.records.map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('内容一致时不再上传（幂等）', async () => {
    const store = new MemoryStore(key);
    const local = localDoc([rec('a', BASE + 1)]);
    await sync(store, local);
    const second = await sync(store, local, 1);

    expect(second.pushed).toBe(false);
    expect(second.revision).toBe(1);
    expect(store.pushes).toBe(1);
  });

  it('云端多出来的记录会补进本机', async () => {
    const store = new MemoryStore(key);
    store.doc = localDoc([rec('cloud', BASE + 1)], 1, BASE);
    store.revision = 1;

    const out = await sync(store, localDoc([rec('local', BASE + 2)]), 1);
    expect(out.addedFromRemote).toBe(1);
    expect(out.doc.records.map((r) => r.id)).toEqual(['cloud', 'local']);
    expect(store.doc?.records.map((r) => r.id)).toEqual(['cloud', 'local']);
  });

  it('并发写入：后写不会覆盖先写，两边记录都保住', async () => {
    const store = new MemoryStore(key);
    store.doc = localDoc([rec('a', BASE + 1)]);
    store.revision = 1;

    // 第一次 push 之前，另一台设备插进来写了 b
    store.beforePush = () => {
      store.inject(
        docFromRecords([rec('a', BASE + 1), rec('b', BASE + 2)], {
          epoch: 1,
          epochAt: BASE,
          device: 'dev-other',
        }),
      );
    };

    const out = await sync(store, localDoc([rec('c', BASE + 3)]), 1);

    expect(out.retries).toBeGreaterThanOrEqual(1);
    expect(store.doc?.records.map((r) => r.id).sort()).toEqual(['a', 'b', 'c']);
    expect(out.doc.records.map((r) => r.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('创建时撞车（另一台设备先建好）也能合并', async () => {
    const store = new MemoryStore(key);
    store.beforePush = () => {
      store.inject(
        docFromRecords([rec('first', BASE + 1)], { epoch: 1, epochAt: BASE, device: 'dev-other' }),
      );
    };

    const out = await sync(store, localDoc([rec('second', BASE + 2)]));
    expect(out.doc.records.map((r) => r.id).sort()).toEqual(['first', 'second']);
    expect(store.doc?.records).toHaveLength(2);
  });

  it('本机清空（新 epoch）后，云端旧记录不会被拉回来', async () => {
    const store = new MemoryStore(key);
    store.doc = docFromRecords([rec('old', BASE + 1), rec('old2', BASE + 2)], {
      epoch: 1,
      epochAt: BASE,
      device: 'dev-other',
    });
    store.revision = 1;

    const now = BASE + 600_000;
    const local = localDoc([], 2, now);
    const out = await sync(store, local, 1);

    expect(out.doc.records).toHaveLength(0);
    expect(store.doc?.records).toHaveLength(0);
    expect(store.doc?.epoch).toBe(2);
  });

  it('keyCheck 不匹配时直接拒绝，不写云端', async () => {
    const store = new MemoryStore(key);
    store.doc = localDoc([rec('a', BASE + 1)]);
    store.revision = 1;
    store.keyCheck = 'someone-elses-check';

    await expect(sync(store, localDoc([rec('b', BASE + 2)]), 1)).rejects.toBeInstanceOf(CloudError);
    expect(store.pushes).toBe(0);
  });

  it('云端有非法记录时丢弃并计数，经验按单词数重算', async () => {
    const store = new MemoryStore(key);
    store.doc = {
      schema: 1,
      epoch: 1,
      epochAt: BASE,
      updatedAt: BASE,
      device: 'dev-other',
      records: [
        rec('good', BASE + 1),
        { ...rec('bad', BASE + 2), words: -3 } as unknown as TrainRecord,
      ],
    };
    store.revision = 1;

    const out = await sync(store, localDoc([]), 1);
    expect(out.droppedFromRemote).toBe(1);
    expect(out.doc.records.map((r) => r.id)).toEqual(['good']);
  });
});

describe('fetchCloudDoc', () => {
  it('只读拉取不会写云端', async () => {
    const store = new MemoryStore(key);
    store.doc = localDoc([rec('a', BASE + 1)]);
    store.revision = 4;

    const fetched = await fetchCloudDoc({ api: store, vaultId, keyCheck, key });
    expect(fetched?.row.revision).toBe(4);
    expect(fetched?.doc.records).toHaveLength(1);
    expect(store.pushes).toBe(0);
  });

  it('云端没有存档时返回 null', async () => {
    const store = new MemoryStore(key);
    expect(await fetchCloudDoc({ api: store, vaultId, keyCheck, key })).toBeNull();
  });
});
