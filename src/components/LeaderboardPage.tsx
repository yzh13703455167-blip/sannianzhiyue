import { loadCloudConfig } from "../domain/cloud/local";
import { useEffect, useState, type ReactNode } from "react";
import type { LevelProgress } from "../domain/realm";
import type { Totals } from "../domain/stats";
import type {
  LeaderboardState,
  LeaderboardActions,
} from "../hooks/useLeaderboard";
import type { BoardScope } from "../domain/cloud/leaderboard";
import { formatStudyTime } from "../domain/focusTime";
interface Props {
  corner: ReactNode;
  state: LeaderboardState;
  progress: LevelProgress;
  totals: Totals;
  onRefresh: () => void;
  onSaveNickname: LeaderboardActions["setNickname"];
  onOpenSave: () => void;
  actions: LeaderboardActions;
}
export function LeaderboardPage({
  corner,
  state,
  progress,
  totals,
  onRefresh,
  onSaveNickname,
  onOpenSave,
  actions,
}: Props) {
  const fixedUsername = loadCloudConfig()?.kind === "account";
  const [draft, setDraft] = useState(state.nickname),
    [editing, setEditing] = useState(false),
    [code, setCode] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [goalFor, setGoalFor] = useState(""),
    [target, setTarget] = useState("300");
  useEffect(() => {
    onRefresh();
  }, []);
  useEffect(() => setDraft(state.nickname), [state.nickname]);
  const act = async (
    c: string,
    action: Parameters<LeaderboardActions["friendAction"]>[1],
    value?: number,
  ) => {
    setBusy(true);
    const result = await actions.friendAction(c, action, value);
    setBusy(false);
    setMessage(
      result.ok
        ? action === "request"
          ? "申请已发送"
          : action === "accept"
            ? "已成为好友"
            : action === "goal"
              ? "共同目标已更新"
              : "已移除"
        : (result.error ?? "操作失败"),
    );
    if (result.ok) {
      setCode("");
      setGoalFor("");
    }
  };
  return (
    <div className="page page--rank">
      {corner}
      <header className="page-head">
        <h1 className="page-head__title">排行榜</h1>
        <p className="page-head__sub">同道同行，各有进境</p>
      </header>
      {!state.configured ? (
        <section className="panel">
          <p className="study-help">
            开启云存档后，可以添加好友、共同修炼和查看榜单。
          </p>
          <button
            className="btn btn--primary"
            type="button"
            onClick={onOpenSave}
          >
            开启云存档
          </button>
          {state.message && <p className="study-help">{state.message}</p>}
        </section>
      ) : (
        <>
          <section className="panel lb-me">
            <div className="lb-me__row">
              <div>
                <small>我的名号</small>
                <h2>
                  {state.nickname}{" "}
                  <button
                    type="button"
                    className="study-link"
                    disabled={fixedUsername}
                    onClick={() => setEditing((v) => !v)}
                  >
                    {fixedUsername ? "账号用户名" : "改名"}
                  </button>
                </h2>
                <p className="study-help">
                  好友码{" "}
                  <b className="friend-code">{state.myPublicId || "连接中"}</b>
                </p>
              </div>
              <div className="lb-me__score">
                <b>{state.myRank === null ? "—" : `#${state.myRank}`}</b>
                <small>{state.metric === "week" ? formatStudyTime(state.weekSeconds) : `${totals.exp.toLocaleString()} EXP`}</small>
                {state.metric === "week" && <small>
                  {state.weekSeconds === state.previousWeekSeconds
                    ? "与上周持平"
                    : `比上周${state.weekSeconds > state.previousWeekSeconds ? "多" : "少"} ${formatStudyTime(Math.abs(state.weekSeconds - state.previousWeekSeconds))}`}
                </small>}
              </div>
            </div>
            <p className="study-help">
              {progress.level.major} · {progress.level.stage}{" "}
              {progress.level.name}
            </p>
            {editing && (
              <form
                className="study-form-row"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  const r = await onSaveNickname(draft);
                  setBusy(false);
                  if (r.ok) setEditing(false);
                  else setMessage(r.error ?? "保存失败");
                }}
              >
                <input
                  aria-label="昵称"
                  maxLength={12}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <button className="btn btn--primary" disabled={busy}>
                  保存
                </button>
              </form>
            )}
          </section>
          <section className="panel">
            <div className="lb-tabs" role="tablist" aria-label="榜单范围">
              {(
                [
                  ["all", "全服榜"],
                  ["realm", "同境界榜"],
                  ["friends", "好友榜"],
                ] as const
              ).map(([scope, label]) => (
                <button
                  key={scope}
                  role="tab"
                  aria-selected={state.scope === scope}
                  type="button"
                  className={`lb-tab${state.scope === scope ? " is-on" : ""}`}
                  onClick={() =>
                    actions.select(scope as BoardScope, state.metric)
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="lb-head">
              <select
                aria-label="排行指标"
                value={state.metric}
                onChange={(e) =>
                  actions.select(state.scope, e.target.value as "exp" | "week")
                }
              >
                <option value="exp">累计经验</option>
                <option value="week">本周专注</option>
              </select>
              <button
                type="button"
                className="study-link"
                disabled={state.phase === "loading"}
                onClick={onRefresh}
              >
                {state.phase === "loading" ? "连接中…" : "刷新"}
              </button>
            </div>
            <p className="study-help">
              {state.scope === "realm"
                ? `${progress.level.major}境界内排名 · `
                : ""}
              {state.metric === "week"
                ? "周一00:00起，按中国标准时间统计"
                : "累计真实修炼经验"}{" "}
              · 打开榜单或点刷新时更新成绩
            </p>
            {state.message && (
              <p className="lb-error" role="alert">
                {state.message}
              </p>
            )}
            {state.rows.length > 0 ? (
              <ol className="lb-list">
                {state.rows.map((row) => (
                  <li
                    key={row.publicId}
                    className={`lb-row${row.publicId === state.myPublicId ? " is-me" : ""}`}
                  >
                    <span className="lb-row__rank">{row.rank}</span>
                    <span className="lb-row__name">
                      {row.nickname}
                      {row.publicId === state.myPublicId ? " · 我" : ""}
                      <small>{row.realm}</small>
                    </span>
                    <span className="lb-row__exp">
                      {state.metric === "week"
                        ? formatStudyTime(row.weekSeconds ?? 0)
                        : row.exp.toLocaleString()}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              state.phase === "ready" && (
                <p className="study-help">这个榜暂时没有其他修士。</p>
              )
            )}
          </section>
          {state.scope === "friends" && (
            <section className="panel">
              <h2 className="panel__title">同道好友</h2>
              <form
                className="study-form-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(code, "request");
                }}
              >
                <input
                  aria-label="好友码"
                  autoCapitalize="none"
                  maxLength={10}
                  value={code}
                  placeholder="输入对方10位好友码"
                  onChange={(e) => setCode(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={busy}
                >
                  加好友
                </button>
              </form>
              <p className="study-help">
                对方接受后加入好友榜。共同目标按你们两人本周专注时长自动推进。
              </p>
              <ul className="study-friends">
                {state.friends.map((f) => (
                  <li key={f.publicId}>
                    <div className="panel__head">
                      <b>{f.nickname}</b>
                      <small>
                        {f.status === "accepted"
                          ? "已是好友"
                          : f.incoming
                            ? "向你发来申请"
                            : "等待对方接受"}
                      </small>
                    </div>
                    {f.status === "accepted" && (
                      <>
                        <p className="study-help">
                          本周 {formatStudyTime(f.weekSeconds)} · 比上周{" "}
                          {f.weekSeconds >= f.previousSeconds ? "多" : "少"}{" "}
                          {formatStudyTime(
                            Math.abs(f.weekSeconds - f.previousSeconds),
                          )}
                        </p>
                        <p className="study-help">
                          共同目标{" "}
                          {Math.floor((state.weekSeconds + f.weekSeconds) / 60)}{" "}
                          / {f.weeklyTargetMinutes} 分钟
                          {state.weekSeconds + f.weekSeconds >=
                          f.weeklyTargetMinutes * 60
                            ? " · 已达成"
                            : ""}
                        </p>
                        <div className="quest__bar">
                          <div
                            className="quest__fill"
                            style={{
                              width: `${Math.min(100, ((state.weekSeconds + f.weekSeconds) / (f.weeklyTargetMinutes * 60)) * 100)}%`,
                            }}
                          />
                        </div>
                      </>
                    )}
                    <div className="btn-row">
                      {f.status === "pending" && f.incoming && (
                        <button
                          className="btn btn--primary"
                          disabled={busy}
                          onClick={() => void act(f.publicId, "accept")}
                        >
                          接受
                        </button>
                      )}
                      {f.status === "accepted" && (
                        <button
                          className="btn"
                          onClick={() => {
                            setGoalFor(
                              goalFor === f.publicId ? "" : f.publicId,
                            );
                            setTarget(String(f.weeklyTargetMinutes));
                          }}
                        >
                          调整共同目标
                        </button>
                      )}
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() => void act(f.publicId, "remove")}
                      >
                        {f.status === "accepted"
                          ? "移除好友"
                          : f.incoming
                            ? "婉拒"
                            : "撤回申请"}
                      </button>
                    </div>
                    {goalFor === f.publicId && (
                      <form
                        className="study-form-row"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void act(f.publicId, "goal", Number(target));
                        }}
                      >
                        <input
                          aria-label="共同目标分钟"
                          type="number"
                          min={30}
                          max={6000}
                          required
                          value={target}
                          onChange={(e) => setTarget(e.target.value)}
                        />
                        <button className="btn btn--primary" disabled={busy}>
                          保存
                        </button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
              {state.friends.length === 0 && (
                <p className="study-help">还没有好友，先互相交换好友码。</p>
              )}
            </section>
          )}
        </>
      )}
      {message && (
        <p className="study-help" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
