/**
 * 云端存档的加密层。
 *
 * 设计目标：
 *  1. Supabase 项目里只有一个 `anon` 公钥（它会被打进前端 JS，等于公开的）。
 *     所以**绝不能**把明文进度放上去 —— 必须在上传前就地加密。
 *  2. 恢复密钥由本机生成，只给用户看，不上传。云端只保存它的哈希派生值。
 *     数据库泄露、anon key 泄露，都读不出任何单词记录。
 *  3. 新设备只要输入恢复密钥，就能重新推导出同一把 AES 密钥。
 *
 * 密钥派生：
 *   恢复密钥（120 bit，24 个 base32 字符）
 *     ├─ vaultId   = SHA-256(app:vault:v1:key)      → 数据库主键，用来找到「你的那一行」
 *     ├─ keyCheck  = SHA-256(app:check:v1:key)      → 明文存在行里，用来确认密钥对不对
 *     └─ AES-GCM 密钥 = PBKDF2-SHA256(key, salt=vaultId, 120000 次) → 加密实际内容
 */

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const KEY_LENGTH = 24;
const GROUP = 4;

/** 恢复密钥里允许出现的字符（去掉容易看错的 0/O/1/I） */
const KEY_RE = new RegExp(`^[${ALPHABET}]{${KEY_LENGTH}}$`);

export const RECOVERY_PACK_PREFIX = 'RC1';
export const PBKDF2_ITERATIONS = 120_000;

/** 复制成独立的 ArrayBuffer：新版 TS 对 Uint8Array<ArrayBufferLike> 与 BlobPart 的兼容性检查更严 */
function asBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return copy.buffer;
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
    throw new Error('当前浏览器不支持安全随机数（crypto.getRandomValues），无法生成恢复密钥');
  }
  crypto.getRandomValues(bytes);
  return bytes;
}

/** 生成一个 120 bit 的恢复密钥（已格式化，形如 ABCD-EFGH-...） */
export function generateRecoveryKey(): string {
  const bytes = randomBytes(KEY_LENGTH);
  let raw = '';
  // 直接对 32 取模会有偏差，但 256 % 32 === 0，这里没有取模偏差
  for (let i = 0; i < KEY_LENGTH; i += 1) raw += ALPHABET[bytes[i] % ALPHABET.length];
  return formatRecoveryKey(raw);
}

export function formatRecoveryKey(raw: string): string {
  const groups: string[] = [];
  for (let i = 0; i < raw.length; i += GROUP) groups.push(raw.slice(i, i + GROUP));
  return groups.join('-');
}

/**
 * 把用户输入（可能带空格、横线、小写）规范化为 24 个字符。
 * 认不出就返回 null —— 绝不猜测，避免把错密钥当成对的。
 */
export function normalizeRecoveryKey(input: string): string | null {
  // 只做大小写与分隔符归一化：0/O、1/I 不在字母表里，猜错反而会把错密钥当成对的
  const cleaned = input.toUpperCase().replace(/[\s\-_]/g, '');
  if (!KEY_RE.test(cleaned)) return null;
  return cleaned;
}

export function isValidRecoveryKey(input: string): boolean {
  return normalizeRecoveryKey(input) !== null;
}

const encoder = new TextEncoder();

function toHex(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = '';
  for (let i = 0; i < view.length; i += 1) out += view[i].toString(16).padStart(2, '0');
  return out;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return toHex(digest);
}

/** 数据库主键：由恢复密钥 + 应用变体共同决定，无法反推密钥 */
export function vaultIdFor(recoveryKey: string, appId: string): Promise<string> {
  return sha256Hex(`${appId}:vault:v1:${normalizeRecoveryKey(recoveryKey) ?? recoveryKey}`).then(
    (hex) => hex.slice(0, 40),
  );
}

/** 写在明文里的校验值：解密前先比对，密钥不对立刻报错而不是吐出一堆乱码 */
export function keyCheckFor(recoveryKey: string, appId: string): Promise<string> {
  return sha256Hex(`${appId}:check:v1:${normalizeRecoveryKey(recoveryKey) ?? recoveryKey}`).then(
    (hex) => hex.slice(0, 40),
  );
}

const keyCache = new Map<string, Promise<CryptoKey>>();

/** 由恢复密钥推导 AES-GCM-256 密钥；同一会话里只算一次（PBKDF2 很贵） */
export function deriveContentKey(recoveryKey: string, vaultId: string): Promise<CryptoKey> {
  const normalized = normalizeRecoveryKey(recoveryKey) ?? recoveryKey;
  const cacheKey = `${vaultId}:${normalized}`;
  const cached = keyCache.get(cacheKey);
  if (cached) return cached;

  const task = (async () => {
    const baseKey = await crypto.subtle.importKey(
      'raw',
      encoder.encode(normalized),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: encoder.encode(vaultId),
        iterations: PBKDF2_ITERATIONS,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  })();
  keyCache.set(cacheKey, task);
  // 派生失败不要留下坏缓存
  task.catch(() => keyCache.delete(cacheKey));
  return task;
}

// ───────────────────────────── base64 / gzip ─────────────────────────────

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export type Encoding = 'gzip' | 'raw';

/**
 * 压缩。记录多了以后 JSON 很容易上兆，gzip 通常能压到 1/5，
 * 既省流量也避开 Supabase 的请求体积上限。
 * 老浏览器没有 CompressionStream 时退化为不压缩，功能不受影响。
 */
export async function compress(bytes: Uint8Array): Promise<{ bytes: Uint8Array; encoding: Encoding }> {
  if (typeof CompressionStream === 'undefined' || typeof Response === 'undefined') {
    return { bytes, encoding: 'raw' };
  }
  try {
    const stream = new Blob([asBuffer(bytes)]).stream().pipeThrough(new CompressionStream('gzip'));
    const packed = new Uint8Array(await new Response(stream).arrayBuffer());
    return { bytes: packed, encoding: 'gzip' };
  } catch {
    return { bytes, encoding: 'raw' };
  }
}

export async function decompress(bytes: Uint8Array, encoding: Encoding): Promise<Uint8Array> {
  if (encoding === 'raw') return bytes;
  if (typeof DecompressionStream === 'undefined' || typeof Response === 'undefined') {
    throw new Error('当前浏览器不支持解压云端存档（缺少 DecompressionStream），请升级系统后重试');
  }
  const stream = new Blob([asBuffer(bytes)]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ───────────────────────────── 加解密 ─────────────────────────────

export interface EncryptedBlob {
  iv: string;
  ciphertext: string;
  encoding: Encoding;
}

export async function encryptJson(value: unknown, key: CryptoKey): Promise<EncryptedBlob> {
  const json = JSON.stringify(value);
  const packed = await compress(encoder.encode(json));
  const iv = randomBytes(12);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: asBuffer(iv) }, key, asBuffer(packed.bytes));
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipher)),
    encoding: packed.encoding,
  };
}

export async function decryptJson(blob: EncryptedBlob, key: CryptoKey): Promise<unknown> {
  const iv = base64ToBytes(blob.iv);
  const cipher = base64ToBytes(blob.ciphertext);
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: asBuffer(iv) }, key, asBuffer(cipher));
  } catch {
    throw new Error('恢复密钥不匹配，无法解开云端存档');
  }
  const bytes = await decompress(new Uint8Array(plain), blob.encoding);
  return JSON.parse(new TextDecoder().decode(bytes));
}

// ───────────────────────────── 恢复包 ─────────────────────────────

/**
 * 「恢复包」= 服务地址 + 密钥，一行字符串。
 * 单靠恢复密钥只能恢复「服务地址已经写进构建」的情况；
 * 如果你还没把 Supabase 地址写死进应用，就用恢复包，换设备时一次粘贴搞定。
 */
export function buildRecoveryPack(url: string, recoveryKey: string, anonKey?: string): string {
  const key = normalizeRecoveryKey(recoveryKey) ?? recoveryKey;
  // 带上 anon key：它本来就是公开的（会打进前端包），但换设备时少一步复制
  return anonKey
    ? `${RECOVERY_PACK_PREFIX}|${url}|${anonKey}|${key}`
    : `${RECOVERY_PACK_PREFIX}|${url}|${key}`;
}

export interface ParsedRecoveryInput {
  url?: string;
  anonKey?: string;
  recoveryKey: string;
}

export type RecoveryParseResult =
  | { ok: true; value: ParsedRecoveryInput }
  | { ok: false; error: string };

export function parseRecoveryInput(input: string): RecoveryParseResult {
  const text = input.trim();
  if (text.length === 0) return { ok: false, error: '请先粘贴恢复密钥' };

  if (text.startsWith(`${RECOVERY_PACK_PREFIX}|`)) {
    const parts = text.split('|');
    if (parts.length < 3) {
      return { ok: false, error: '恢复包格式不完整，应形如 RC1|https://xxx.supabase.co|XXXX-...' };
    }
    const url = parts[1].trim();
    // 4 段 = 带 anon key；3 段 = 只带地址（anon key 走构建时内置或手动填写）
    const anonKey = parts.length >= 4 ? parts[2].trim() : undefined;
    const key = normalizeRecoveryKey(parts.slice(anonKey ? 3 : 2).join(''));
    if (!url) return { ok: false, error: '恢复包里缺少服务地址' };
    if (!key) return { ok: false, error: '恢复包里的恢复密钥格式不对' };
    return { ok: true, value: { url, anonKey, recoveryKey: key } };
  }

  const key = normalizeRecoveryKey(text);
  if (!key) {
    return {
      ok: false,
      error: '恢复密钥应为 24 个字符（字母 A-Z 去掉 I/O，数字 2-9），可以带横线',
    };
  }
  return { ok: true, value: { recoveryKey: key } };
}

/** 只用于测试：清掉派生密钥缓存 */
export function __clearKeyCache(): void {
  keyCache.clear();
}
