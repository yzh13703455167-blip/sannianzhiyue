import { useEffect, useState } from "react";
import { AccountRecovery } from "./AccountRecovery";
import type { PasswordAccountControl } from "../hooks/usePasswordAccount";
import type { CloudActions, CloudSnapshot } from "../hooks/useCloudSync";
export function AccountCard({
  control,
  cloud,
}: {
  control: PasswordAccountControl;
  cloud: { state: CloudSnapshot; actions: CloudActions };
}) {
  const [mode, setMode] = useState<"login" | "register">("login"),
    [name, setName] = useState(""),
    [phone, setPhone] = useState(""),
    [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState(""),
    [remember, setRemember] = useState(true),
    [show, setShow] = useState(false),
    [changing, setChanging] = useState(false),
    [old, setOld] = useState(""),
    [next, setNext] = useState(""),
    [nextConfirm, setNextConfirm] = useState(""),
    [error, setError] = useState(""),
    [confirmOut, setConfirmOut] = useState(false),
    [showNewRecoveryCode, setShowNewRecoveryCode] = useState(false);
  useEffect(() => {
    if (control.account?.username) setName(control.account.username);
    setConfirmOut(false);
    setShow(false);
    setChanging(false);
    setOld("");
    setNext("");
    setNextConfirm("");
    setPassword("");
    setConfirm("");
    setMode("login");
  }, [control.account?.id]);
  const connected =
    !!control.account &&
    control.phase !== "needs-login" &&
    control.phase !== "guest";
  return (
    <section className="panel account-card" aria-label="账号登录">
      <div className="panel__head">
        <h2 className="panel__title">修行者账号</h2>
        {control.phase === "offline" && <small>离线使用中</small>}
      </div>
      {connected ? (
        <>
          <div className="account-card__identity">
            <span className="account-card__seal">修</span>
            <div>
              <strong>{control.account!.username}</strong>
              <p>同一账号，手机与电脑同步修炼</p>
            </div>
          </div>
          <p className="study-help">
            {cloud.state.phase === "syncing"
              ? "正在同步修炼进度…"
              : cloud.state.phase === "synced"
                ? "修炼记录、分类、目标和约定已同步"
                : cloud.state.message ?? (cloud.state.pending
                  ? "本机有改动待同步"
                  : cloud.state.lastSyncedAt
                    ? `上次已同步 · ${new Date(cloud.state.lastSyncedAt).toLocaleString("zh-CN", {
                        month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
                      })}`
                    : "进度已保存在本机")}
          </p>
          <div className="btn-row">
            <button
              className="btn btn--primary"
              type="button"
              disabled={control.busy || cloud.state.phase === "syncing"}
              onClick={() => void cloud.actions.syncNow()}
            >
              立即同步
            </button>
            <button
              className="btn"
              type="button"
              onClick={() => {
                setChanging((v) => !v);
                setError("");
              }}
            >
              修改密码
            </button>
            <button
              className="btn"
              type="button"
              disabled={control.busy}
              onClick={() => setConfirmOut((v) => !v)}
            >
              退出登录
            </button>
          </div>
          {confirmOut && (
            <div className="account-card__confirm">
              <p>退出后保留账号进度，并回到本机离线记录。</p>
              <div className="btn-row">
                <button
                  className="btn"
                  type="button"
                  disabled={control.busy}
                  onClick={() => void control.logout()}
                >
                  {control.busy ? "处理中…" : "确认退出"}
                </button>
                <button
                  className="btn"
                  type="button"
                  onClick={() => setConfirmOut(false)}
                >
                  取消
                </button>
              </div>
            </div>
          )}
          {changing && (
            <form
              className="account-form"
              onSubmit={async (e) => {
                e.preventDefault();
                setError("");
                if (next !== nextConfirm) {
                  setError("两次新密码不一致");
                  return;
                }
                if (await control.changePassword(old, next)) {
                  setChanging(false);
                  setOld("");
                  setNext("");
                  setNextConfirm("");
                }
              }}
            >
              <label>
                原密码
                <input
                  aria-label="原密码"
                  type="password"
                  autoComplete="current-password"
                  value={old}
                  onChange={(e) => setOld(e.target.value)}
                  required
                />
              </label>
              <label>
                新密码
                <input
                  aria-label="新密码"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  required
                />
              </label>
              <label>
                确认新密码
                <input
                  aria-label="确认新密码"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={nextConfirm}
                  onChange={(e) => setNextConfirm(e.target.value)}
                  required
                />
              </label>
              <button className="btn btn--primary" disabled={control.busy}>
                保存新密码
              </button>
            </form>
          )}
        </>
      ) : (
        <>
          <p className="study-help">
            换手机、换浏览器不用重新注册：输入原手机号或用户名和密码，登录后自动恢复并同步修炼进度。首次使用才需要注册。
          </p>
          <div className="lb-tabs" role="tablist" aria-label="登录或注册">
            {(["login", "register"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                className={`lb-tab${mode === m ? " is-on" : ""}`}
                onClick={() => {
                  setMode(m);
                  setPassword("");
                  setConfirm("");
                  setError("");
                  control.clearMessage();
                }}
              >
                {m === "login" ? "登录账号" : "注册账号"}
              </button>
            ))}
          </div>
          <form
            className="account-form"
            onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              setShowNewRecoveryCode(false);
              if (mode === "register" && password !== confirm) {
                setError("两次密码不一致");
                return;
              }
              if (
                await control.authenticate(
                  mode,
                  name || control.account?.username || "",
                  password,
                  remember,
                  phone,
                )
              ) {
                setShowNewRecoveryCode(mode === "register");
                setPassword("");
                setConfirm("");
              }
            }}
          >
            <label>
              {mode === "register" ? "用户名" : "手机号或用户名"}
              <input
                aria-label="用户名"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={24}
                placeholder={mode === "register" ? "2–12字，中文、字母、数字或下划线" : "输入注册时的手机号或用户名"}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            {mode === "register" && <label>手机号<input aria-label="手机号" name="phone" type="tel" autoComplete="tel-national" maxLength={20} placeholder="11位中国大陆手机号，用于登录" value={phone} onChange={e=>setPhone(e.target.value)} required /></label>}
            <label>
              密码
              <span className="account-form__password">
                <input
                  aria-label="密码"
                  name="password"
                  type={show ? "text" : "password"}
                  autoComplete={
                    mode === "register" ? "new-password" : "current-password"
                  }
                  minLength={8}
                  maxLength={128}
                  placeholder="8–128个字符"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="study-link"
                  aria-label={show ? "隐藏密码" : "显示密码"}
                  onClick={() => setShow((v) => !v)}
                >
                  {show ? "隐藏" : "显示"}
                </button>
              </span>
            </label>
            {mode === "register" && (
              <label>
                确认密码
                <input
                  aria-label="确认密码"
                  name="confirm-password"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  required
                />
              </label>
            )}
            <label className="account-form__remember">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              保持登录（30天）
            </label>
            <button
              type="submit"
              className="btn btn--primary account-form__submit"
              disabled={control.busy}
            >
              {control.busy
                ? "正在处理…"
                : mode === "login"
                  ? "登录并恢复进度"
                  : "创建账号并保存进度"}
            </button>
            {mode === "register" && (
              <p className="study-help">
                用户名和手机号不可重复，英文字母不区分大小写。手机号不做短信验证，也不公开展示；注册后请保存恢复码，用于忘记密码时找回。首次注册会保存本机离线记录。
              </p>
            )}
          </form>
        </>
      )}
      <AccountRecovery control={control} connected={connected} showNewRecoveryCode={showNewRecoveryCode} />
      {(error || control.message) && (
        <p className="account-card__message" role="status">
          {error || control.message}
        </p>
      )}
    </section>
  );
}
