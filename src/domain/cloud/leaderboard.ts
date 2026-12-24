import { SAVE_APP_ID } from "../../config/variant";
import { isAccountServer } from "../passwordAccount";
/**
 * 排行榜客户端：同样只走 PostgREST 的两个 RPC，不引额外依赖。
 *
 * 身份 = 云端存档的 vaultId（由恢复密钥派生）。昵称全服唯一，
 * 所以两个人不可能用同一个名字上榜；改昵称不会换号。
 */

import type { ServerConfig } from "./supabase";
import { CloudError } from "./supabase";

const REQUEST_TIMEOUT_MS = 12_000;

export interface LeaderRow {
  /** 1 起的名次 */
  rank: number;
  weekSeconds?: number;
  previousSeconds?: number;
  nickname: string;
  exp: number;
  realm: string;
  /** 服务端给的短 id，只用于认出「我这一行」 */
  publicId: string;
}

export type SubmitResult =
  | { status: "ok"; rank: number; publicId: string }
  | { status: "nickname_taken" }
  | { status: "bad_nickname" }
  | { status: "bad_account" };

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

/** 把服务端返回的任意数组整理成列表；坏数据直接丢掉，不让页面崩 */
export function normalizeRows(raw: unknown): LeaderRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: LeaderRow[] = [];
  raw.forEach((item, index) => {
    if (!item || typeof item !== "object") return;
    const row = item as Record<string, unknown>;
    const nickname = str(row.nickname).trim();
    if (!nickname) return;
    rows.push({
      rank: num(row.rank, index + 1),
      nickname,
      exp: Math.max(0, Math.floor(num(row.exp))),
      realm: str(row.realm),
      weekSeconds: Math.max(0, num(row.week_seconds)),
      previousSeconds: Math.max(0, num(row.previous_seconds)),
      publicId: str(row.public_id),
    });
  });
  return rows.sort((a, b) => a.rank - b.rank);
}

export class LeaderboardApi {
  private config: ServerConfig;
  private fetchImpl: typeof fetch;

  constructor(config: ServerConfig, fetchImpl: typeof fetch = fetch) {
    this.config = config;
    this.fetchImpl = (input, init) => fetchImpl.call(globalThis, input, init);
  }

  async rpc<T>(name: string, body: unknown): Promise<T> {
    const controller =
      typeof AbortController === "undefined" ? null : new AbortController();
    const timer = controller
      ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
      : null;
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.config.url}/rest/v1/rpc/${name}`, {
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
        aborted ? "连接排行榜超时，请检查网络" : "连不上云端，请检查网络",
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
        /PGRST202|Could not find the function/i.test(text)
      ) {
        throw new CloudError(
          "schema_missing",
          "云端榜单需要更新，请由项目管理员运行 study-social.sql",
        );
      }
      throw new CloudError(
        "server",
        `排行榜返回错误（HTTP ${res.status}）`,
        text.slice(0, 200),
      );
    }
    try {
      return (text ? JSON.parse(text) : null) as T;
    } catch {
      throw new CloudError("bad_response", "排行榜返回了看不懂的内容");
    }
  }

  async top(limit = 50): Promise<LeaderRow[]> {
    const raw = await this.rpc<unknown>("leaderboard_top", { p_limit: limit });
    return normalizeRows(raw);
  }

  async submit(input: {
    accountId: string;
    nickname: string;
    exp: number;
    realm: string;
    weekStart?: string;
    weekSeconds?: number;
    previousSeconds?: number;
  }): Promise<SubmitResult> {
    const out = await this.rpc<Record<string, unknown> | null>(
      input.weekStart ? "study_submit" : "leaderboard_submit",
      {
        p_account_id: input.accountId,
        p_nickname: input.nickname,
        p_exp: Math.max(0, Math.floor(input.exp)),
        p_realm: input.realm.slice(0, 40),
        ...(input.weekStart
          ? {
              p_week_start: input.weekStart,
              p_week_seconds: input.weekSeconds ?? 0,
              p_previous_seconds: input.previousSeconds ?? 0,
            }
          : {}),
      },
    );
    const status = str(out?.status);
    if (status === "ok") {
      return {
        status: "ok",
        rank: num(out?.rank, 0),
        publicId: str(out?.public_id),
      };
    }
    if (status === "nickname_taken") return { status: "nickname_taken" };
    if (status === "bad_nickname") return { status: "bad_nickname" };
    if (status === "bad_account") return { status: "bad_account" };
    throw new CloudError("bad_response", "排行榜没有返回提交结果");
  }
}

export type BoardScope = "all" | "realm" | "friends";
export type BoardMetric = "exp" | "week";
export interface StudyFriend {
  publicId: string;
  nickname: string;
  realm: string;
  status: "pending" | "accepted";
  incoming: boolean;
  weekSeconds: number;
  previousSeconds: number;
  weeklyTargetMinutes: number;
}
export function normalizeFriends(raw: unknown): StudyFriend[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) =>
    r &&
    typeof r.public_id === "string" &&
    typeof r.nickname === "string" &&
    ["pending", "accepted"].includes(r.status)
      ? [
          {
            publicId: r.public_id,
            nickname: r.nickname,
            realm: str(r.realm),
            status: r.status,
            incoming: r.incoming === true,
            weekSeconds: Math.max(0, num(r.week_seconds)),
            previousSeconds: Math.max(0, num(r.previous_seconds)),
            weeklyTargetMinutes: Math.max(
              30,
              num(r.weekly_target_minutes, 300),
            ),
          },
        ]
      : [],
  );
}
export async function fetchStudyBoard(
  api: LeaderboardApi,
  accountId: string,
  scope: BoardScope,
  metric: BoardMetric,
) {
  const raw = await api.rpc<Record<string, unknown>>("study_board", {
    p_account_id: accountId,
    p_scope: scope,
    p_metric: metric,
    p_limit: 200,
  });
  return {
    rows: normalizeRows(raw?.rows),
    myRank: typeof raw?.my_rank === "number" ? raw.my_rank : null,
  };
}
