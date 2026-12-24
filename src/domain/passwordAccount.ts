import { SAVE_APP_ID, STORAGE_KEY } from "../config/variant";
import {
  bytesToBase64,
  base64ToBytes,
  normalizeRecoveryKey,
} from "./cloud/crypto";
export const ACCOUNT_CHANGED = "realm-password-account-change";
export const SIGNED_OUT_KEY = `${STORAGE_KEY}/account-signed-out`;
export interface VaultEnvelope {
  version: 1;
  iterations: 600000;
  salt: string;
  iv: string;
  ciphertext: string;
}
export interface PasswordAccount {
  id: string;
  username: string;
  vaultId: string;
  keyCheck: string;
  envelope: VaultEnvelope;
  phoneMasked?: string | null;
  recoveryReady?: boolean;
}
export function normalizePhone(input: string): string {
  const phone = input.trim().replace(/[\s-]/g, "").replace(/^\+?86(?=1\d{10}$)/, "");
  if (!/^1[3-9]\d{9}$/.test(phone)) throw new Error("请填写11位中国大陆手机号");
  return phone;
}
export function normalizeLogin(input: string): string {
  if (/^\+?86[\s-]*1[3-9]/.test(input.trim()) || /^1[3-9][\d\s-]{9,}$/.test(input.trim())) return normalizePhone(input);
  return normalizeUsername(input).name;
}
/** Separate from the public vault ID/key-check; the server stores only its hash. */
export async function recoveryTokenFor(secret: string): Promise<string> {
  const normalized = normalizeRecoveryKey(secret);
  if (!normalized) throw new Error("恢复码格式不正确");
  const hash = await secureCrypto().digest("SHA-256", new TextEncoder().encode(`${SAVE_APP_ID}:account-recovery:v1:${normalized}`));
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, "0")).join("");
}
export function accountApiUrl(): string {
  return `${window.location.origin}/api`;
}
export function isAccountServer(url: string): boolean {
  try {
    return new URL(url).pathname.replace(/\/$/, "") === "/api";
  } catch {
    return false;
  }
}
export function normalizeUsername(input: string): {
  name: string;
  key: string;
} {
  const name = input.trim().normalize("NFKC");
  if (
    [...name].length < 2 ||
    [...name].length > 12 ||
    !/^[\p{L}\p{N}_]+$/u.test(name)
  )
    throw new Error("用户名需为2–12个字，只能包含中文、字母、数字或下划线");
  return { name, key: name.toLowerCase() };
}
function secureCrypto() {
  if (!globalThis.crypto?.subtle)
    throw new Error(
      "账号加密登录需要HTTPS；当前局域网HTTP地址可预览和离线修炼，请改用安全预览地址登录",
    );
  return globalThis.crypto.subtle;
}
const buf = (bytes: Uint8Array) => Uint8Array.from(bytes).buffer;
async function wrappingKey(password: string, salt: Uint8Array) {
  const subtle = secureCrypto(),
    base = await subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveKey"],
    );
  return subtle.deriveKey(
    { name: "PBKDF2", salt: buf(salt), iterations: 600000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
const aad = (username: string) =>
  new TextEncoder().encode(
    `realm-account-v1:${SAVE_APP_ID}:${normalizeUsername(username).key}`,
  );
export async function wrapRecoveryKey(
  secret: string,
  password: string,
  username: string,
): Promise<VaultEnvelope> {
  const normalized = normalizeRecoveryKey(secret);
  if (!normalized) throw new Error("存档密钥格式不正确");
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12)),
    key = await wrappingKey(password, salt);
  const cipher = await secureCrypto().encrypt(
    { name: "AES-GCM", iv: buf(iv), additionalData: aad(username) },
    key,
    new TextEncoder().encode(normalized),
  );
  return {
    version: 1,
    iterations: 600000,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipher)),
  };
}
export async function unwrapRecoveryKey(
  envelope: VaultEnvelope,
  password: string,
  username: string,
): Promise<string> {
  try {
    if (envelope.version !== 1 || envelope.iterations !== 600000) throw Error();
    const salt = base64ToBytes(envelope.salt),
      iv = base64ToBytes(envelope.iv);
    if (
      salt.length !== 16 ||
      iv.length !== 12 ||
      base64ToBytes(envelope.ciphertext).length !== 40
    )
      throw Error();
    const key = await wrappingKey(password, salt),
      plain = await secureCrypto().decrypt(
        { name: "AES-GCM", iv: buf(iv), additionalData: aad(username) },
        key,
        buf(base64ToBytes(envelope.ciphertext)),
      );
    const secret = normalizeRecoveryKey(new TextDecoder().decode(plain));
    if (!secret) throw Error();
    return secret;
  } catch {
    throw new Error("当前浏览器无法解锁账号存档，原有本机进度已保留");
  }
}
export async function accountRequest<T>(
  path: string,
  body?: unknown,
): Promise<T> {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(`${accountApiUrl()}/${path}`, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Realm-App": SAVE_APP_ID,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    let data;
    try {
      data = await res.json();
    } catch {
      throw new Error("登录服务未部署，请使用包含账号服务的Netlify完整部署包");
    }
    if (!res.ok) {
      const error = new Error(data.message ?? "账号操作失败") as Error & {
        status?: number;
      };
      error.status = res.status;
      throw error;
    }
    return data as T;
  } catch (e) {
    if (
      e instanceof TypeError ||
      (e instanceof DOMException && e.name === "AbortError")
    )
      throw new Error("暂时连不上账号服务，请检查网络后重试");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
