import { ACCOUNT_CHANGED } from "../domain/passwordAccount";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  checkNickname,
  loadNickname,
  loadPublicId,
  saveNickname,
  savePublicId,
} from "../domain/account";
import {
  LeaderboardApi,
  fetchStudyBoard,
  normalizeFriends,
  type LeaderRow,
  type StudyFriend,
  type BoardScope,
  type BoardMetric,
} from "../domain/cloud/leaderboard";
import { loadCloudConfig } from "../domain/cloud/local";
import { CloudError } from "../domain/cloud/supabase";
import { IS_TEST } from "../config/variant";
import { useDayKey } from "./useDayKey";
import { secondsInWeek, shiftDate, weekStartKey } from "../domain/focusTime";
import type { TrainRecord } from "../domain/records";
export interface LeaderboardState {
  configured: boolean;
  nickname: string;
  rows: LeaderRow[];
  friends: StudyFriend[];
  myPublicId: string;
  myRank: number | null;
  phase: "off" | "idle" | "loading" | "ready" | "error";
  message: string | null;
  scope: BoardScope;
  metric: BoardMetric;
  weekSeconds: number;
  previousWeekSeconds: number;
}
export interface LeaderboardActions {
  refresh: () => Promise<void>;
  setNickname: (name: string) => Promise<{ ok: boolean; error?: string }>;
  select: (scope: BoardScope, metric: BoardMetric) => void;
  friendAction: (
    code: string,
    action: "request" | "accept" | "remove" | "goal",
    target?: number,
  ) => Promise<{ ok: boolean; error?: string }>;
}
export function useLeaderboard({
  exp,
  realm,
  records,
  visible,
}: {
  exp: number;
  realm: string;
  records: TrainRecord[];
  visible: boolean;
}): { state: LeaderboardState; actions: LeaderboardActions } {
  const day = useDayKey(),
    week = weekStartKey(day),
    seconds = secondsInWeek(records, week),
    previous = secondsInWeek(records, shiftDate(week, -7));
  const [state, setState] = useState<LeaderboardState>(() => ({
    configured: false,
    nickname: loadNickname(),
    rows: [],
    friends: [],
    myPublicId: loadPublicId(),
    myRank: null,
    phase: "off",
    message: null,
    scope: "all",
    metric: "exp",
    weekSeconds: seconds,
    previousWeekSeconds: previous,
  }));
  const stateRef = useRef(state);
  stateRef.current = state;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const scoreRef = useRef({ exp, realm, week, seconds, previous });
  scoreRef.current = { exp, realm, week, seconds, previous };
  const requestRef = useRef(0);
  const lastSubmittedRef = useRef<string | null>(null);
  const account = useCallback(() => {
    if (IS_TEST) return null;
    const cfg = loadCloudConfig();
    return cfg
      ? {
          api: new LeaderboardApi({ url: cfg.url, anonKey: cfg.anonKey }),
          id: cfg.vaultId,
        }
      : null;
  }, []);
  const submit = useCallback(
    async (name: string, skipUnchanged = false) => {
      const a = account();
      if (!a) throw new Error(IS_TEST ? "测试版不上榜" : "请先启用云存档");
      const s = scoreRef.current;
      const key = JSON.stringify([a.id, name, s]);
      if (skipUnchanged && lastSubmittedRef.current === key && loadPublicId()) return;
      const out = await a.api.submit({
        accountId: a.id,
        nickname: name,
        exp: s.exp,
        realm: s.realm,
        weekStart: s.week,
        weekSeconds: s.seconds,
        previousSeconds: s.previous,
      });
      if (out.status !== "ok")
        throw new Error(
          out.status === "nickname_taken"
            ? "这个昵称已被使用"
            : "昵称或账号不符合要求",
        );
      if (account()?.id !== a.id) return;
      lastSubmittedRef.current = key;
      saveNickname(name);
      savePublicId(out.publicId);
      setState((v) => ({
        ...v,
        nickname: name,
        myPublicId: out.publicId,
        configured: true,
        weekSeconds: s.seconds,
      }));
    },
    [account],
  );
  const loadBoard = useCallback(async (publishScore: boolean) => {
    if (!visibleRef.current) return;
    const seq = ++requestRef.current,
      a = account();
    if (!a) {
      setState((s) => ({
        ...s,
        configured: false,
        phase: "off",
        message: IS_TEST ? "测试进度与正式榜单隔离" : null,
      }));
      return;
    }
    setState((s) => ({
      ...s,
      configured: true,
      phase: "loading",
      message: null,
    }));
    try {
      if (publishScore || !stateRef.current.myPublicId) {
        await submit(loadNickname() || `修士${a.id.slice(-4)}`, true);
      }
      if (seq !== requestRef.current || !visibleRef.current) return;
      const { scope, metric } = stateRef.current;
      const [board, friends] = await Promise.all([
        fetchStudyBoard(a.api, a.id, scope, metric),
        scope === "friends"
          ? a.api.rpc<unknown>("study_friends", { p_account_id: a.id }).then(normalizeFriends)
          : undefined,
      ]);
      if (seq !== requestRef.current || !visibleRef.current) return;
      setState((s) => ({
        ...s,
        ...board,
        friends: friends ?? s.friends,
        phase: "ready",
        message: null,
      }));
    } catch (e) {
      if (seq !== requestRef.current || !visibleRef.current) return;
      setState((s) => ({
        ...s,
        phase: "error",
        message: e instanceof Error ? e.message : "榜单暂时无法连接",
      }));
    }
  }, [account, submit]);
  const refresh = useCallback(() => loadBoard(true), [loadBoard]);
  useEffect(() => {
    const update = () => {
      requestRef.current++;
      lastSubmittedRef.current = null;
      const configured = Boolean(account());
      setState((s) => ({
        ...s,
        configured,
        nickname: loadNickname(),
        myPublicId: loadPublicId(),
        rows: [],
        friends: [],
        myRank: null,
        scope: "all",
        metric: "exp",
        phase: configured ? "idle" : "off",
        message: null,
      }));
    };
    window.addEventListener(ACCOUNT_CHANGED, update);
    return () => window.removeEventListener(ACCOUNT_CHANGED, update);
  }, [account]);
  const select = useCallback(
    (scope: BoardScope, metric: BoardMetric) => {
      stateRef.current = { ...stateRef.current, scope, metric };
      setState((s) => ({ ...s, scope, metric, rows: [], myRank: null }));
      void loadBoard(false);
    },
    [loadBoard],
  );
  const setNickname = useCallback(
    async (name: string) => {
      const check = checkNickname(name);
      if (!check.ok) return { ok: false, error: check.error };
      try {
        await submit(check.value);
        await loadBoard(false);
        return { ok: true };
      } catch (e) {
        return {
          ok: false,
          error: e instanceof Error ? e.message : "保存失败",
        };
      }
    },
    [submit, loadBoard],
  );
  const friendAction = useCallback(
    async (
      code: string,
      action: "request" | "accept" | "remove" | "goal",
      target = 300,
    ) => {
      if (!/^[a-f0-9]{10}$/i.test(code.trim()))
        return { ok: false, error: "请输入10位好友码" };
      const a = account();
      if (!a) return { ok: false, error: "请先启用云存档" };
      try {
        const out = await a.api.rpc<{ status: string }>("study_friend_action", {
          p_account_id: a.id,
          p_public_id: code.trim().toLowerCase(),
          p_action: action,
          p_target: target,
        });
        if (out.status !== "ok") {
          const messages: Record<string, string> = {
            not_found: "没有找到这个好友码，请让对方先打开排行榜",
            self: "不能添加自己",
            pending: "已有待处理的好友申请",
            already_friends: "你们已经是好友",
            not_allowed: "当前无法执行，请刷新后重试",
          };
          return { ok: false, error: messages[out.status] ?? "好友操作失败" };
        }
        await loadBoard(false);
        return { ok: true };
      } catch (e) {
        return {
          ok: false,
          error: e instanceof CloudError ? e.message : "操作失败，请检查网络",
        };
      }
    },
    [account, loadBoard],
  );
  return { state: { ...state, weekSeconds: seconds, previousWeekSeconds: previous }, actions: { refresh, setNickname, select, friendAction } };
}
