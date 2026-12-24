import { SAVE_APP_ID } from "../../config/variant";
import { isAccountServer } from "../passwordAccount";
/**
 * Supabase 客户端（只用到 PostgREST 的两个 RPC）。
 *
 * 刻意不引入 @supabase/supabase-js：
 *  - 只是两个 POST，用 fetch 就够，少一个几十 KB 的依赖；
 *  - 不碰 Supabase Auth —— 本应用的身份是「恢复密钥派生出的 vault_id」，
 *    不需要邮箱、密码、验证码，也不会因为第三方库升级而改变行为。
 */

export type PushStatus = "created" | "updated" | "conflict" | "key_mismatch";

export interface CloudRow {
  vault_id: string;
  revision: number;
  device: string | null;
  updated_at: string;
  client_updated_at: number;
  iv: string;
  ciphertext: string;
  encoding: string;
  key_check: string;
  size_bytes: number;
}

export interface PushArgs {
  vaultId: string;
  app: string;
  keyCheck: string;
  iv: string;
  ciphertext: string;
  encoding: string;
  clientUpdatedAt: number;
  baseRevision: number;
  device: string;
  sizeBytes: number;
}

export type CloudErrorCode =
  | "config"
  | "network"
  | "schema_missing"
  | "auth"
  | "server"
  | "bad_response"
  | "key_mismatch"
  | "crypto";

export class CloudError extends Error {
  code: CloudErrorCode;
  detail?: string;

  constructor(code: CloudErrorCode, message: string, detail?: string) {
    super(message);
    this.name = "CloudError";
    this.code = code;
    this.detail = detail;
  }
}

export interface ServerConfig {
  url: string;
  anonKey: string;
}

export type UrlCheck = { ok: true; url: string } | { ok: false; error: string };

/** 校验并规范化服务地址；http 只允许本机调试用 */
export function normalizeServerUrl(input: string): UrlCheck {
  const raw = input.trim();
  if (!raw) return { ok: false, error: "请填写 Supabase 项目地址" };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return {
      ok: false,
      error: "地址格式不对，应形如 https://xxxx.supabase.co",
    };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "地址必须以 https:// 开头" };
  }
  const isLocal = ["127.0.0.1", "localhost", "::1"].includes(parsed.hostname);
  if (parsed.protocol === "http:" && !isLocal) {
    return {
      ok: false,
      error: "正式环境必须用 https 地址（http 只允许本机调试）",
    };
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, error: "地址里不要带参数，只填项目根地址即可" };
  }
  // 控制台经常让人复制到 https://xxx.supabase.co/rest/v1/，
  // 这里自动去掉 REST 前缀，避免拼成 /rest/v1/rest/v1/rpc
  let path = parsed.pathname.replace(/\/+$/, "");
  if (path.endsWith("/rest/v1")) path = path.slice(0, -"/rest/v1".length);
  else if (path.endsWith("/rest")) path = path.slice(0, -"/rest".length);
  return { ok: true, url: `${parsed.origin}${path}` };
}

/** anon key 是 JWT，做一次宽松校验，挡住把 service_role key 贴进来的常见错误 */
export function checkAnonKey(
  input: string,
): { ok: true; key: string } | { ok: false; error: string } {
  const key = input.trim();
  if (!key) return { ok: false, error: "请填写 anon public key" };
  if (key.length < 30)
    return {
      ok: false,
      error: "anon key 太短，请完整复制 Supabase 里的 anon public key",
    };
  if (key.split(".").length === 3) {
    try {
      const payload = JSON.parse(
        atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
      ) as { role?: string };
      if (payload.role && payload.role !== "anon") {
        return {
          ok: false,
          error: `这是 ${payload.role} key，不能放在前端。请改用 anon public key。`,
        };
      }
    } catch {
      /* 不是标准 JWT 就跳过检查（新版 publishable key 也不是 JWT） */
    }
  }
  if (key.startsWith("sb_secret_") || key.startsWith("service_role")) {
    return {
      ok: false,
      error:
        "这是 secret / service_role 密钥，绝对不能放到前端。请改用 Publishable key。",
    };
  }
  if (key.startsWith("sb_publishable_") || key.split(".").length === 3) {
    return { ok: true, key };
  }
  return { ok: true, key };
}

const REQUEST_TIMEOUT_MS = 25_000;

export class CloudApi {
  readonly config: ServerConfig;
  private fetchImpl: typeof fetch;

  constructor(config: ServerConfig, fetchImpl: typeof fetch = fetch) {
    this.config = config;
    // 必须显式绑定到 globalThis：`this.fetchImpl(...)` 会把 this 指到 CloudApi 实例上，
    // 浏览器会抛 "Illegal invocation"（Safari 尤其严格），表现为莫名其妙的「连不上云端」。
    this.fetchImpl = (input, init) => fetchImpl.call(globalThis, input, init);
  }

  get endpoint(): string {
    return `${this.config.url}/rest/v1/rpc`;
  }

  private async rpc<T>(name: string, body: unknown): Promise<T> {
    const controller =
      typeof AbortController === "undefined" ? null : new AbortController();
    const timer = controller
      ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
      : null;
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.endpoint}/${name}`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(isAccountServer(this.config.url)
            ? { "X-Realm-App": SAVE_APP_ID }
            : {}),
          Accept: "application/json",
          apikey: this.config.anonKey,
          Authorization: `Bearer ${this.config.anonKey}`,
        },
        body: JSON.stringify(body),
        signal: controller?.signal,
      });
    } catch (err) {
      const aborted = (err as Error)?.name === "AbortError";
      throw new CloudError(
        "network",
        aborted
          ? "连接云端超时，请检查网络后重试"
          : "连不上云端，请检查网络或服务地址",
        (err as Error)?.message,
      );
    } finally {
      if (timer) clearTimeout(timer);
    }

    const text = await res.text().catch(() => "");
    if (!res.ok) {
      if (
        isAccountServer(this.config.url) &&
        (res.status === 401 || res.status === 403)
      ) {
        if (typeof window !== "undefined")
          window.dispatchEvent(
            new CustomEvent("realm-account-session-expired", {
              detail: {
                vaultId:
                  (body as { p_vault_id?: string; p_account_id?: string })
                    ?.p_vault_id ??
                  (body as { p_account_id?: string })?.p_account_id,
              },
            }),
          );
        throw new CloudError(
          "auth",
          "登录已过期，请重新登录；当前进度已保存在本机",
        );
      }
      if (isAccountServer(this.config.url)) {
        let message = "账号同步暂时不可用";
        try {
          message = JSON.parse(text).message ?? message;
        } catch {}
        throw new CloudError("server", message);
      }

      if (
        res.status === 404 ||
        /PGRST202|Could not find the function|does not exist/i.test(text)
      ) {
        throw new CloudError(
          "schema_missing",
          "云端还没建好数据表：请先在 Supabase → SQL Editor 里运行一次建表脚本",
          text.slice(0, 300),
        );
      }
      if (res.status === 401 || res.status === 403) {
        throw new CloudError(
          "auth",
          "Supabase 拒绝了这个 anon key，请重新复制一次",
          text.slice(0, 300),
        );
      }
      throw new CloudError(
        "server",
        `云端返回错误（HTTP ${res.status}）`,
        text.slice(0, 300),
      );
    }

    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      throw new CloudError(
        "bad_response",
        "云端返回了看不懂的内容，请稍后重试",
        text.slice(0, 200),
      );
    }
    return parsed as T;
  }

  async pull(vaultId: string): Promise<CloudRow | null> {
    const row = await this.rpc<CloudRow | null>("sync_pull", {
      p_vault_id: vaultId,
    });
    if (row === null || row === undefined) return null;
    if (
      typeof row !== "object" ||
      typeof (row as CloudRow).revision !== "number"
    ) {
      throw new CloudError("bad_response", "云端返回的存档格式不对");
    }
    return row;
  }

  async push(
    args: PushArgs,
  ): Promise<{ status: PushStatus; row: CloudRow | null }> {
    const out = await this.rpc<{ status?: string; row?: CloudRow | null }>(
      "sync_push",
      {
        p_vault_id: args.vaultId,
        p_app: args.app,
        p_key_check: args.keyCheck,
        p_iv: args.iv,
        p_ciphertext: args.ciphertext,
        p_encoding: args.encoding,
        p_client_updated_at: args.clientUpdatedAt,
        p_base_revision: args.baseRevision,
        p_device: args.device,
        p_size_bytes: args.sizeBytes,
      },
    );
    const status = out?.status;
    if (
      status !== "created" &&
      status !== "updated" &&
      status !== "conflict" &&
      status !== "key_mismatch"
    ) {
      throw new CloudError("bad_response", "云端没有返回同步结果");
    }
    return { status, row: out?.row ?? null };
  }
}

/** 把异常翻译成给用户看的一句话 */
export function describeCloudError(err: unknown): string {
  if (err instanceof CloudError) return err.message;
  if (err instanceof Error) return err.message;
  return "同步失败，请稍后重试";
}
