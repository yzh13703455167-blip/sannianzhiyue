import type { ReactNode } from "react";
import { FocusCalendarCharts } from "./FocusCalendarCharts";
import { RecordsBoard } from "./RecordsBoard";
import { cultivationJourney } from "../domain/journey";
import { useStudySettings } from "../hooks/useStudySettings";
import { useDayKey } from "../hooks/useDayKey";
import type { TrainRecord } from "../domain/records";
import { focusSummary } from "../domain/focusStats";
import { formatRealmPath, type LevelProgress } from "../domain/realm";
import type { CloudSnapshot } from "../hooks/useCloudSync";

interface Props {
  corner: ReactNode;
  records: readonly TrainRecord[];
  progress: LevelProgress;
  totals: { exp: number; focusMinutes: number };
  streak: number;
  activeDays: number;
  sync?: {
    state: Pick<CloudSnapshot, "phase" | "lastSyncedAt" | "pending" | "message">;
    needsLogin: boolean;
    onSync: () => void;
  };
}

const n = (value: number) => Math.floor(value * 10) / 10;
const syncTime = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
});

export function StatsPage({
  corner,
  records,
  progress,
  totals,
  streak,
  activeDays,
  sync,
}: Props) {
  const day = useDayKey();
  const { settings } = useStudySettings();
  const focus = focusSummary(records, day, settings);
  const journey = cultivationJourney(records, settings);
  const maxDay = Math.max(25, ...focus.last7.map((day) => day.minutes));

  // 环形占比：固定 6 色，最多 6 段
  const palette = ["#e8c46a", "#7fb2ff", "#8fe0c0", "#c79bff", "#ff9f7a"];
  let acc = 0;
  const segments = focus.categories.map((slice, index) => {
    const dash = slice.share * 100;
    const segment = {
      ...slice,
      color: palette[index % palette.length]!,
      dash,
      offset: acc,
    };
    acc += dash;
    return segment;
  });
  const weekTotal = focus.last7.reduce((sum, day) => sum + day.minutes, 0);
  const syncing = sync?.state.phase === "syncing";
  const syncStatus = sync && !syncing
    ? sync.state.message ?? (
      sync.needsLogin ? "登录后可同步其他设备的记录"
      : sync.state.pending ? "本机有记录待同步"
      : sync.state.lastSyncedAt ? `最近同步 ${syncTime.format(sync.state.lastSyncedAt)}`
      : "等待首次同步"
    )
    : null;

  return (
    <div className="page page--stats">
      {corner}

      <header className="page-head page-head--record-sync">
        <div>
          <h1 className="page-head__title">修行录</h1>
          {sync && <p className="page-head__sub" role="status">{syncing ? "正在合并两端记录…" : syncStatus}</p>}
        </div>
        {sync && (
          <button type="button" className="study-link" disabled={syncing} onClick={sync.onSync}>
            {sync.needsLogin ? "登录同步" : "同步记录"}
          </button>
        )}
      </header>

      <section className="panel stats-hero">
        <div className="stats-hero__big">
          <b>{n(focus.todayMinutes)}</b>
          <span>分钟</span>
        </div>
        <div className="stats-hero__side">
          <span className="stats-hero__label">今日专注</span>
          <p className="stats-hero__goal">
            {focus.todayMinutes > 0
              ? `今天已经修了 ${focus.todaySessions} 轮`
              : "今天还没有开始"}
          </p>
          <div className="stats-hero__row">
            <span>
              本周 <b>{n(focus.weekMinutes)}</b>
            </span>
            <span>
              本月 <b>{n(focus.monthMinutes)}</b>
            </span>
          </div>
          <div className="stats-hero__row">
            <span>
              连续 <b>{streak}</b> 天
            </span>
            <span>累计 {Math.floor(totals.focusMinutes / 60)} 小时</span>
          </div>
          <div className="stats-hero__row stats-hero__row--muted">
            <span>
              今日 <b>{focus.todaySessions}</b> 轮
            </span>
            <span>
              日均 <b>{focus.dailyAverage}</b> 分钟
            </span>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel__head">
          <h2 className="panel__title">近 7 天</h2>
          <span className="panel__hint">共 {n(weekTotal)} 分钟</span>
        </div>
        <div className="bars" role="img" aria-label="近 7 天专注时长">
          {focus.last7.map((day, index) => {
            const height = Math.max(
              2,
              Math.round((day.minutes / maxDay) * 100),
            );
            const isToday = index === focus.last7.length - 1;
            return (
              <div className="bars__col" key={day.date}>
                <span className="bars__value">
                  {day.minutes > 0 ? n(day.minutes) : ""}
                </span>
                <div className="bars__track">
                  <div
                    className={`bars__fill${isToday ? " is-today" : ""}${day.minutes === 0 ? " is-empty" : ""}`}
                    style={{ height: `${height}%` }}
                  />
                </div>
                <span className="bars__label">{day.label}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel">
        <div className="panel__head">
          <h2 className="panel__title">修炼时段</h2>
          <span className="panel__hint">按实际专注时段统计</span>
        </div>
        <div className="hours" role="img" aria-label="24 小时修炼分布">
          {focus.hourHistogram.map((minutes, hour) => {
            const max = Math.max(1, ...focus.hourHistogram);
            return (
              <div className="hours__col" key={hour}>
                <div className="hours__track">
                  <div
                    className="hours__fill"
                    style={{ height: `${Math.round((minutes / max) * 100)}%` }}
                  />
                </div>
                {hour % 6 === 0 && <span className="hours__label">{hour}</span>}
              </div>
            );
          })}
        </div>
      </section>

      {focus.categoryDetails.length > 0 && (
        <section className="panel">
          <h2 className="panel__title">修炼分类</h2>
          <div className="donut-row">
            <div className="donut">
              <svg viewBox="0 0 42 42" aria-hidden="true">
                <circle
                  cx="21"
                  cy="21"
                  r="15.9"
                  fill="none"
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth="6"
                />
                {segments.map((segment) => (
                  <circle
                    key={segment.label}
                    cx="21"
                    cy="21"
                    r="15.9"
                    fill="none"
                    stroke={segment.color}
                    strokeWidth="6"
                    strokeDasharray={`${segment.dash} ${100 - segment.dash}`}
                    strokeDashoffset={-segment.offset}
                    transform="rotate(-90 21 21)"
                  />
                ))}
              </svg>
              <div className="donut__center">
                <b>{Math.floor(focus.totalMinutes / 60)}</b>
                <span>小时</span>
              </div>
            </div>
            <ul className="legend">
              {focus.categoryDetails.map((segment,index) => (
                <li key={segment.label}>
                  <i style={{ background: segments.find(s=>s.label===segment.label)?.color ?? palette[index%palette.length] }} />
                  <span className="legend__name">{segment.label}</span>
                  <span className="legend__value">
                    {n(segment.minutes)} 分钟
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <FocusCalendarCharts calendar={focus.calendar} />

      <section className="panel">
        <h2 className="panel__title">修行境界</h2>
        <dl className="kv">
          <div className="kv__row kv__row--stack">
            <dt>当前境界</dt>
            <dd className="kv__realm">{formatRealmPath(progress.level)}</dd>
          </div>
          <div className="kv__row">
            <dt>累计经验</dt>
            <dd>
              <b>{totals.exp.toLocaleString("en-US")}</b> EXP
            </dd>
          </div>
          <div className="kv__row">
            <dt>修炼天数</dt>
            <dd>
              连续 <b>{streak}</b> 天 · 累计 {activeDays} 天 · 最长{" "}
              {focus.bestStreak} 天
            </dd>
          </div>
          <div className="kv__row">
            <dt>番茄钟</dt>
            <dd>
              共 <b>{focus.totalSessions}</b> 轮 · {n(focus.totalMinutes)} 分钟
            </dd>
          </div>
        </dl>
      </section>

      <section className="panel">
        <h2 className="panel__title">我的突破历程</h2>
        {journey.length === 0 ? (
          <p className="study-help">
            第一次突破大境界后，在这里留下属于你的修炼历程。
          </p>
        ) : (
          <ol className="study-journey">
            {journey.map((j) => (
              <li key={j.index}>
                <b>{j.name}</b>
                <time>{new Date(j.enteredAt).toLocaleDateString("zh-CN")}</time>
                <p>
                  从{j.from}修炼至此，用时 {Math.floor(j.daysSpent * 10) / 10}{" "}
                  天 · 专注 {Math.floor(j.focusSeconds / 60)} 分钟
                  {j.mainCategory && <> · 主要修习：{j.mainCategory}</>}
                </p>
              </li>
            ))}
          </ol>
        )}
        <p className="study-help">
          按真实记录和当前经验曲线回溯；旧中途收功时长由经验估算。
        </p>
      </section>
      <RecordsBoard records={[...records]} />
    </div>
  );
}
