/**
 * 同步引擎：把「本地文档 ↔ 云端密文」对齐。
 *
 * 一次 synсOnce 的流程：
 *   拉取云端行 → 解密 → 与本地合并 → 若内容有差异就带 revision 上传
 *
 * 并发安全靠服务端的乐观锁：
 *   sync_push 只在 `p_base_revision == 服务端当前 revision` 时写入，
 *   否则返回 conflict 和**服务端当前那一行**。
 *   客户端拿到后立刻重新合并、再传，因此不存在「后写覆盖先写」。
 */

import { decryptJson, encryptJson, type Encoding } from "./crypto";
import { mergeDocs, normalizeDoc, sameRecords, type CloudDoc } from "./doc";
import {
  CloudError,
  type CloudRow,
  type PushArgs,
  type PushStatus,
} from "./supabase";

/** 同步引擎只依赖这两个方法，方便测试时替换成内存实现 */
export interface CloudStore {
  pull(vaultId: string): Promise<CloudRow | null>;
  push(args: PushArgs): Promise<{ status: PushStatus; row: CloudRow | null }>;
}

export interface ReadRowResult {
  row: CloudRow;
  doc: CloudDoc;
  dropped: number;
}

/** 解密并校验一行云端记录；密钥不对会在这里抛错 */
export async function readRow(
  row: CloudRow,
  key: CryptoKey,
): Promise<ReadRowResult> {
  const encoding: Encoding = row.encoding === "gzip" ? "gzip" : "raw";
  const raw = await decryptJson(
    { iv: row.iv, ciphertext: row.ciphertext, encoding },
    key,
  );
  const { doc, dropped } = normalizeDoc(raw, row.device ?? "remote");
  return { row, doc, dropped };
}

export interface FetchCloudOptions {
  api: CloudStore;
  vaultId: string;
  keyCheck: string;
  key: CryptoKey;
}

/** 只读拉取（用于「新设备恢复」预览，不会写云端） */
export async function fetchCloudDoc(
  options: FetchCloudOptions,
): Promise<ReadRowResult | null> {
  const row = await options.api.pull(options.vaultId);
  if (!row) return null;
  if (row.key_check !== options.keyCheck) {
    throw new CloudError("key_mismatch", "这行存档不属于当前恢复密钥");
  }
  return readRow(row, options.key);
}

export interface SyncOptions extends FetchCloudOptions {
  api: CloudStore;
  app: string;
  localDoc: CloudDoc;
  baseRevision: number;
  device: string;
  now?: () => number;
  maxAttempts?: number;
}

export interface SyncOutcome {
  doc: CloudDoc;
  revision: number;
  row: CloudRow | null;
  /** 云端原本有多少条 */
  totalRemote: number;
  /** 这次从云端补进本机的条数 */
  addedFromRemote: number;
  /** 云端记录里被丢弃的非法条数 */
  droppedFromRemote: number;
  /** 是否真的上传了 */
  pushed: boolean;
  /** 是否因为并发冲突重试过 */
  retries: number;
}

export async function syncOnce(options: SyncOptions): Promise<SyncOutcome> {
  const now = options.now ?? Date.now;
  const maxAttempts = Math.max(1, Math.min(8, options.maxAttempts ?? 5));
  const localIds = new Set(options.localDoc.records.map((r) => r.id));

  let doc = options.localDoc;
  let row: CloudRow | null = await options.api.pull(options.vaultId);
  let totalRemote = 0;
  let droppedFromRemote = 0;
  let retries = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (attempt > 0) retries += 1;

    if (row) {
      if (row.key_check !== options.keyCheck) {
        throw new CloudError(
          "key_mismatch",
          "云端这行存档的校验值与当前恢复密钥不一致",
        );
      }
      const remote = await readRow(row, options.key);
      if (attempt === 0) totalRemote = remote.doc.records.length;
      droppedFromRemote += remote.dropped;

      const merged = mergeDocs(doc, remote.doc);
      const contentEqual =
        merged.epoch === remote.doc.epoch &&
        merged.epochAt === remote.doc.epochAt &&
        sameRecords(merged.records, remote.doc.records) &&
        JSON.stringify(merged.settings) === JSON.stringify(remote.doc.settings);

      doc = merged;
      if (contentEqual) {
        // 云端已经有全部内容（可能只是本机 revision 落后），直接采纳服务端版本号
        return {
          doc: { ...merged, updatedAt: now() },
          revision: row.revision,
          row,
          totalRemote,
          addedFromRemote: countNew(merged.records, localIds),
          droppedFromRemote,
          pushed: false,
          retries,
        };
      }

      const encrypted = await encryptJson(
        { ...merged, updatedAt: now() },
        options.key,
      );
      const result = await options.api.push({
        vaultId: options.vaultId,
        app: options.app,
        keyCheck: options.keyCheck,
        iv: encrypted.iv,
        ciphertext: encrypted.ciphertext,
        encoding: encrypted.encoding,
        clientUpdatedAt: now(),
        baseRevision: row.revision,
        device: options.device,
        sizeBytes: encrypted.ciphertext.length,
      });

      if (result.status === "conflict") {
        // 另一台设备抢先写入了：用它返回的最新行重新合并，绝不覆盖
        row = result.row;
        continue;
      }
      if (result.status === "key_mismatch") {
        throw new CloudError(
          "key_mismatch",
          "云端拒绝了这次写入：恢复密钥校验不通过",
        );
      }
      const revision = result.row?.revision ?? row.revision + 1;
      return {
        doc: { ...merged, updatedAt: now() },
        revision,
        row: result.row ?? row,
        totalRemote,
        addedFromRemote: countNew(merged.records, localIds),
        droppedFromRemote,
        pushed: true,
        retries,
      };
    }

    // 云端还没有这一行 → 创建
    const encrypted = await encryptJson(
      { ...doc, updatedAt: now() },
      options.key,
    );
    const result = await options.api.push({
      vaultId: options.vaultId,
      app: options.app,
      keyCheck: options.keyCheck,
      iv: encrypted.iv,
      ciphertext: encrypted.ciphertext,
      encoding: encrypted.encoding,
      clientUpdatedAt: now(),
      baseRevision: 0,
      device: options.device,
      sizeBytes: encrypted.ciphertext.length,
    });

    if (result.status === "conflict") {
      row = result.row;
      continue;
    }
    if (result.status === "key_mismatch") {
      throw new CloudError(
        "key_mismatch",
        "云端拒绝了这次写入：恢复密钥校验不通过",
      );
    }
    totalRemote = 0;
    return {
      doc: { ...doc, updatedAt: now() },
      revision: result.row?.revision ?? 1,
      row: result.row,
      totalRemote: 0,
      addedFromRemote: 0,
      droppedFromRemote: 0,
      pushed: true,
      retries,
    };
  }

  throw new CloudError("server", "云端存档正在被其它设备频繁修改，请稍后重试");
}

function countNew(
  records: readonly { id: string }[],
  before: Set<string>,
): number {
  let n = 0;
  for (const r of records) if (!before.has(r.id)) n += 1;
  return n;
}
