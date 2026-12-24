import { useEffect, useRef, useState } from 'react';
import type { LevelProgress } from '../domain/realm';
import { FOCUS_EXP_PER_MINUTE } from '../domain/records';
import { formatStudyTime } from '../domain/focusTime';

interface Props {
  progress: LevelProgress;
  /** 自增 key，用于重放一次性的增长高亮 */
  pulseKey: number;
  /** 本次增长动画时长（毫秒），十词 5000 / 一词 1500 */
  durationMs: number;
  reduced: boolean;
}

interface GrowRange {
  /** 增长前的百分比 */
  from: number;
  /** 增长后的百分比 */
  to: number;
}

/**
 * 经验面板。
 *
 * 视觉重点放在「当前境界 · 本境界已得 / 本境界所需」上 ——
 * 用户实际关心的是离下一境界还差多少，而不是总经验。
 * 进度条下方只保留「距下一境界还差多少」——总经验不再展示，
 * 因为每一境的门槛是固定的，总经验本身没有意义。
 *
 * 增长反馈**只高亮本次新增的那一段**（旧值 → 新值），
 * 不像以前那样扫过整条进度条 —— 否则看起来像整条填满，会误以为升级了。
 */
export function ExpBar({ progress, pulseKey, durationMs, reduced }: Props) {
  const { level, gainedInLevel, neededInLevel, ratio, remaining, ascended } = progress;
  const pct = Math.round(ratio * 1000) / 10;
  const remainingMinutes = remaining / FOCUS_EXP_PER_MINUTE;
  const nextFocusTime = remainingMinutes < 1
    ? formatStudyTime(Math.round(remainingMinutes * 60))
    : `约 ${formatStudyTime(Math.ceil(remainingMinutes) * 60)}`;

  const [grow, setGrow] = useState<GrowRange | null>(null);
  const [levelChanged, setLevelChanged] = useState(false);
  const prevRef = useRef<{ pct: number; levelIndex: number }>({ pct, levelIndex: level.index });
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { pct, levelIndex: level.index };

    if (timerRef.current) clearTimeout(timerRef.current);

    // 升级会让百分比回落到新境界的起点，这种情况交给升级动画，不做增长高亮
    const sameLevel = prev.levelIndex === level.index;
    const grew = pct > prev.pct + 0.05;

    if (!sameLevel) {
      setLevelChanged(true);
      setGrow(null);
      return;
    }
    setLevelChanged(false);

    if (reduced || !grew) {
      setGrow(null);
      return;
    }

    setGrow({ from: prev.pct, to: pct });
    timerRef.current = setTimeout(() => setGrow(null), durationMs + 120);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [pct, level.index, reduced, pulseKey, durationMs]);

  return (
    <section className="exp-panel" aria-label="修炼经验">
      <div className="exp-focus">
        <span className="exp-focus__realm">{level.name}</span>
        <span className="exp-focus__sep" aria-hidden="true">
          ·
        </span>
        <span className="exp-focus__nums">
          <b>{gainedInLevel}</b>
          <span className="exp-focus__slash" aria-hidden="true">
            /
          </span>
          {neededInLevel}
        </span>
        <span className="exp-focus__unit">EXP</span>
      </div>

      <div className="exp-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className="exp-bar__track">
          <div
            className="exp-bar__fill"
            style={{
              width: `${pct}%`,
              // 升级后进度会回落到新境界起点，这时用短过渡，避免「慢慢倒流」
              transitionDuration: reduced ? '0ms' : levelChanged ? '280ms' : `${durationMs}ms`,
            }}
          />
          {grow && (
            <div
              key={`grow-${pulseKey}`}
              className="exp-bar__grow"
              style={{
                left: `${grow.from}%`,
                width: `${Math.max(grow.to - grow.from, 0.8)}%`,
              }}
              aria-hidden="true"
            >
              <span className="exp-bar__grow-shine" />
            </div>
          )}
          {grow && (
            // 亮头：与填充条同一条缓动曲线，从旧位置跑到新位置
            <span
              key={`head-${pulseKey}`}
              className="exp-bar__head"
              style={
                {
                  '--from': `${grow.from}%`,
                  '--to': `${grow.to}%`,
                } as React.CSSProperties
              }
              aria-hidden="true"
            />
          )}
        </div>
      </div>

      <div className={`exp-bar__meta${ascended ? ' is-done' : ''}`}>
        {ascended ? (
          <span className="exp-bar__done">已至修炼体系终点</span>
        ) : (
          <span className="exp-bar__next">
            {level.isFinal ? '距斗帝圆满还差' : '距下一境界还差'} <b>{remaining}</b> EXP
            {!level.isFinal && <span> · 再专注 {nextFocusTime}解锁回忆</span>}
          </span>
        )}
      </div>
    </section>
  );
}
