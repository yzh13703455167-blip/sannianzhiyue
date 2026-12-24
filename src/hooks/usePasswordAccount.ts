import { useCallback, useEffect, useRef, useState } from "react";
import { SAVE_APP_ID, STORAGE_KEY } from "../config/variant";
import {
  generateRecoveryKey,
  vaultIdFor,
  keyCheckFor,
  normalizeRecoveryKey,
} from "../domain/cloud/crypto";
import { loadCloudConfig } from "../domain/cloud/local";
import { saveNickname, savePublicId } from "../domain/account";
import {
  ACCOUNT_CHANGED,
  SIGNED_OUT_KEY,
  accountRequest,
  normalizeUsername,
  normalizeLogin,
  normalizePhone,
  recoveryTokenFor,
  unwrapRecoveryKey,
  wrapRecoveryKey,
  type PasswordAccount,
} from "../domain/passwordAccount";
import type { CloudActions, CloudSnapshot } from "./useCloudSync";
const PROFILE_KEY = `${STORAGE_KEY}/password-account`;
function cached() {
  try {
    return localStorage.getItem(SIGNED_OUT_KEY)
      ? null
      : (JSON.parse(
          localStorage.getItem(PROFILE_KEY) ?? "null",
        ) as PasswordAccount | null);
  } catch {
    return null;
  }
}
export function usePasswordAccount(cloud: {
  state: CloudSnapshot;
  actions: CloudActions;
}) {
  const cloudRef = useRef(cloud);
  cloudRef.current = cloud;
  const [account, setAccount] = useState<PasswordAccount | null>(cached),
    [phase, setPhase] = useState<
      "guest" | "ready" | "offline" | "needs-login"
    >(() => cached() ? (loadCloudConfig()?.kind === "account" ? "ready" : "needs-login") : "guest"),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const busyRef = useRef(false);
  const generation = useRef(0);
  const checkingRef = useRef<Promise<boolean> | null>(null);
  const adopt = useCallback((a: PasswordAccount, workspaceChanged = false) => {
    const changed = cached()?.id !== a.id;
    localStorage.removeItem(SIGNED_OUT_KEY);
    localStorage.setItem(PROFILE_KEY, JSON.stringify(a));
    if (changed) {
      saveNickname(a.username);
      savePublicId("");
    }
    setAccount(a);
    setPhase("ready");
    if (changed || workspaceChanged) window.dispatchEvent(new Event(ACCOUNT_CHANGED));
  }, []);
  // 进入账号页才核对会话；修炼首页使用已缓存的本机身份与进度。
  const verifySession = useCallback((): Promise<boolean> => {
    if (localStorage.getItem(SIGNED_OUT_KEY) || busyRef.current) return Promise.resolve(false);
    if (checkingRef.current) return checkingRef.current;
    const checkGeneration = generation.current;
    const request = accountRequest<{ account: PasswordAccount }>("auth/me")
      .then(({ account: a }) => {
        if (generation.current !== checkGeneration) return false;
        const cfg = loadCloudConfig();
        if (cfg?.kind === "account" && cfg.accountUserId === a.id) {
          adopt(a);
          return true;
        }
        setAccount(a);
        setPhase("needs-login");
        setMessage("请输入密码解锁这个账号的存档");
        return false;
      })
      .catch((e: Error & { status?: number }) => {
        if (generation.current !== checkGeneration) return false;
        const known = Boolean(cached());
        if (e.status === 401) {
          setPhase(known ? "needs-login" : "guest");
          if (known) setMessage("请重新登录，离线进度已保存在本机");
        } else setPhase(known ? "offline" : "guest");
        return false;
      })
      .finally(() => { checkingRef.current = null; });
    checkingRef.current = request;
    return request;
  }, [adopt]);

  useEffect(() => {
    const finishOfflineLogout = () => {
      if (localStorage.getItem(SIGNED_OUT_KEY) !== "pending") return;
      void accountRequest("auth/logout", {})
        .then(() => {
          if (localStorage.getItem(SIGNED_OUT_KEY) === "pending")
            localStorage.setItem(SIGNED_OUT_KEY, "1");
        })
        .catch(() => {});
    };
    window.addEventListener("online", finishOfflineLogout);
    finishOfflineLogout();
    const expired = (event: Event) => {
      const target = (event as CustomEvent<{ vaultId?: string }>).detail
        ?.vaultId;
      if (target && loadCloudConfig()?.vaultId !== target) return;
      setPhase("needs-login");
      setMessage("登录已过期，请重新登录，当前进度已保存在本机");
    };
    window.addEventListener("realm-account-session-expired", expired);
    return () => {
      window.removeEventListener("online", finishOfflineLogout);
      window.removeEventListener("realm-account-session-expired", expired);
    };
  }, []);
  const authenticate = useCallback(
    async (
      mode: "login" | "register",
      username: string,
      password: string,
      remember: boolean,
      phone?: string,
    ) => {
      if (busyRef.current) return false;
      busyRef.current = true;
      generation.current++;
      setBusy(true);
      setMessage("");
      let credentialsAccepted = false;
      try {
        const name = mode === "register" ? normalizeUsername(username).name : normalizeLogin(username);
        if ([...password].length < 8 || [...password].length > 128)
          throw new Error("密码需为8–128个字符");
        const newSecret = mode === "register" ? normalizeRecoveryKey(generateRecoveryKey())! : null;
        let extra = {};
        if (newSecret) {
          const [vaultId, keyCheck, envelope, recoveryToken] = await Promise.all([
            vaultIdFor(newSecret, SAVE_APP_ID),
            keyCheckFor(newSecret, SAVE_APP_ID),
            wrapRecoveryKey(newSecret, password, name),
            recoveryTokenFor(newSecret),
          ]);
          extra = { vaultId, keyCheck, envelope, phone: normalizePhone(phone ?? ""), recoveryToken };
        }
        const { account: a } = await accountRequest<{
          account: PasswordAccount;
        }>(`auth/${mode}`, { username: name, password, remember, ...extra });
        credentialsAccepted = true;
        const secret = newSecret ?? await unwrapRecoveryKey(a.envelope, password, a.username);
        const [vaultId, keyCheck] = await Promise.all([
          vaultIdFor(secret, SAVE_APP_ID),
          keyCheckFor(secret, SAVE_APP_ID),
        ]);
        if (vaultId !== a.vaultId || keyCheck !== a.keyCheck)
          throw new Error("账号存档校验失败，原有本机进度已保留");
        const result = await cloudRef.current.actions.enterAccount(
          a,
          secret,
          mode === "register",
        );
        if (!result.ok) throw new Error(result.error);
        adopt(a, true);
        setMessage(
          mode === "register"
            ? "账号已创建，本机修炼进度已保存到这个账号"
            : "登录成功，已恢复这个账号的修炼进度",
        );
        return true;
      } catch (e) {
        const detail = e instanceof Error ? e.message : "请稍后重试";
        setMessage(credentialsAccepted
          ? mode === "register"
            ? `账号已创建，请从登录页进入原账号。${detail}`
            : `密码已验证，暂未能进入账号。${detail}`
          : detail);
        return false;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [adopt],
  );
  const logout = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    generation.current++;
    setBusy(true);
    setMessage("");
    try {
      await cloudRef.current.actions.syncNow();
      // A failed local backup aborts logout rather than clearing records.
      await cloudRef.current.actions.leaveAccount();
      localStorage.setItem(SIGNED_OUT_KEY, "1");
      localStorage.removeItem(PROFILE_KEY);
      saveNickname("");
      savePublicId("");
      let remote = true;
      try {
        await accountRequest("auth/logout", {});
      } catch {
        localStorage.setItem(SIGNED_OUT_KEY, "pending");
        remote = false;
      }
      setAccount(null);
      setPhase("guest");
      setMessage(
        remote
          ? "已退出登录，账号进度已保留"
          : "已退出本机；联网后会自动结束服务器会话",
      );
      window.dispatchEvent(new Event(ACCOUNT_CHANGED));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "退出失败，当前进度已保留");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);
  const changePassword = useCallback(
    async (oldPassword: string, newPassword: string) => {
      if (!account || busyRef.current) return false;
      busyRef.current = true;
      setBusy(true);
      setMessage("");
      try {
        const config = loadCloudConfig();
        if (config?.accountUserId !== account.id)
          throw new Error("账号状态已变化，请刷新后重新登录");
        const secret = config.secret;
        if (!secret) throw new Error("请先重新登录解锁存档");
        const envelope = await wrapRecoveryKey(
          secret,
          newPassword,
          account.username,
        );
        await accountRequest("auth/password", {
          userId: account.id,
          vaultId: config.vaultId,
          currentPassword: oldPassword,
          newPassword,
          envelope,
        });
        adopt({ ...account, envelope });
        setMessage("密码已更新，其他设备需要用新密码重新登录");
        return true;
      } catch (e) {
        setMessage(e instanceof Error ? e.message : "密码更新失败");
        return false;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [account, adopt],
  );
  const bindPhone = useCallback(async (phone: string, password: string) => {
    if (!account || busyRef.current) return false;
    busyRef.current = true; setBusy(true); setMessage("");
    try {
      const secret = loadCloudConfig()?.secret;
      if (!secret) throw new Error("请重新登录解锁存档");
      const result = await accountRequest<{account: PasswordAccount}>("auth/bind-phone", {phone: normalizePhone(phone), password, recoveryToken: await recoveryTokenFor(secret)});
      adopt(result.account); setMessage("手机号已绑定，可用手机号和密码登录；请保存恢复码"); return true;
    } catch(e) { setMessage(e instanceof Error ? e.message : "绑定失败"); return false; }
    finally { busyRef.current = false; setBusy(false); }
  }, [account, adopt]);
  const recoverPassword = useCallback(async (identifier: string, code: string, password: string) => {
    if (busyRef.current) return false;
    busyRef.current = true; setBusy(true); setMessage("");
    try {
      if ([...password].length < 8 || [...password].length > 128) throw new Error("密码需为8–128个字符");
      const secret = normalizeRecoveryKey(code);
      if (!secret) throw new Error("恢复码格式不正确");
      const username = normalizeLogin(identifier), recoveryToken = await recoveryTokenFor(secret);
      const {account: a} = await accountRequest<{account: PasswordAccount}>("auth/recovery", {username, recoveryToken});
      if (await vaultIdFor(secret, SAVE_APP_ID) !== a.vaultId || await keyCheckFor(secret, SAVE_APP_ID) !== a.keyCheck) throw new Error("恢复码与这个账号不匹配");
      const envelope = await wrapRecoveryKey(secret, password, a.username);
      await accountRequest("auth/reset", {username, recoveryToken, newPassword: password, envelope});
      setMessage("密码已重置，原修炼进度保留。请用新密码登录，其他设备也需要重新登录。"); return true;
    } catch(e) { setMessage(e instanceof Error ? e.message : "重置失败"); return false; }
    finally { busyRef.current = false; setBusy(false); }
  }, []);
  return {
    account,
    phase,
    busy,
    message,
    authenticate,
    verifySession,
    logout,
    changePassword,
    bindPhone,
    recoverPassword,
    clearMessage: () => setMessage(""),
  };
}
export type PasswordAccountControl = ReturnType<typeof usePasswordAccount>;
