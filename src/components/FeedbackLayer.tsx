import { useEffect, useRef, useState } from 'react';
import type { AvatarVisual } from '../domain/avatar';
import type { TrainEvent } from '../domain/events';
import type { RealmTheme } from '../domain/theme';
import { CultivatorAvatar } from './CultivatorAvatar';
import type { BreakthroughKind } from '../data/realms';
import { ACTIONS } from '../domain/records';
import { formatRealmShort } from '../domain/realm';
import { EnergyGathering, EnergyGain, ENERGY_GATHER_MS, ENERGY_REDUCED_MS } from './EnergyGathering';
import { REALM_CHART_ARTWORK } from './realmChartArtwork';

/** 与 avatar.ts 里的 breakDurationFor 对齐 —— 破而后立播多久，标题卡片就留多久 */
const OVERLAY_MS: Record<BreakthroughKind, number> = {
  none: 0,
  level: 2400,
  stage: 3200,
  major: 3800,
  final: 5200,
};

interface Props {
  event: TrainEvent | null;
  reduced: boolean;
  /** 当前境界的人物形象：点击时整幅悬浮在屏幕上 */
  visual: AvatarVisual;
  theme: RealmTheme;
  ascended: boolean;
}

/** 大境界突破时的一句话：这一境在《斗破》里的标志 */
const MAJOR_KICKER: Record<string, string> = {
  斗之气: '斗气初凝',
  斗者: '斗气旋成',
  斗师: '斗气凝甲',
  大斗师: '斗气化兵',
  斗灵: '斗气通灵',
  斗王: '斗气化翼',
  斗皇: '皇者临空',
  斗宗: '踏空而行',
  斗尊: '空间之力',
  斗圣: '圣者临世',
  斗帝: '万火归心',
};

function overlayTitle(event: TrainEvent): { kicker: string; title: string; sub: string } {
  const { promotion } = event;
  const level = promotion.toLevel;
  switch (promotion.kind) {
    case 'stage':
      return {
        kicker: '九转成圣',
        title: level.name,
        sub: `斗尊巅峰 · ${level.name}${level.detail ? ` · ${level.detail}` : ''}`,
      };
    case 'major':
      return {
        kicker: MAJOR_KICKER[level.major] ?? '大境界突破',
        title: level.major,
        sub: '大境界突破',
      };
    case 'final':
      return {
        kicker: '万火归心',
        title: '斗帝',
        sub: '斗气之巅 · 修炼体系终点',
      };
    default:
      return {
        kicker: '修炼有成',
        title: formatRealmShort(level),
        sub: '境界提升',
      };
  }
}

/** 点击反馈：经验飘字 + 境界突破动画层 */
export function FeedbackLayer({ event, reduced, visual, theme, ascended }: Props) {
  const [toast, setToast] = useState<TrainEvent | null>(null);
  const [overlay, setOverlay] = useState<TrainEvent | null>(null);
  const energyAnchor = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    // 进阶只改变境界，没有新增经验；只播放突破，不能套用经验获得浮层。
    setToast(event && event.expGain > 0 ? event : null);
    setOverlay(null);
    if (!event) return;

    const kind = event.promotion.kind;
    const showOverlay = kind !== 'none';
    const duration = reduced ? ENERGY_REDUCED_MS : ENERGY_GATHER_MS;
    const promotionDelay = event.expGain > 0 ? duration : 0;
    const toastTimer = event.expGain > 0
      ? setTimeout(() => setToast(null), duration)
      : null;
    // Finish gathering before showing a promotion, so the two scenes do not cover each other.
    const startOverlayTimer = showOverlay
      ? setTimeout(() => setOverlay(event), promotionDelay)
      : null;
    const overlayTimer = showOverlay
      ? setTimeout(() => setOverlay(null), promotionDelay + (reduced ? 900 : OVERLAY_MS[kind]))
      : null;

    return () => {
      if (toastTimer) clearTimeout(toastTimer);
      if (startOverlayTimer) clearTimeout(startOverlayTimer);
      if (overlayTimer) clearTimeout(overlayTimer);
    };
  }, [event, reduced]);

  const info = overlay ? overlayTitle(overlay) : null;
  const art = REALM_CHART_ARTWORK[visual.artwork];
  const artworkTop = Math.max(0,art.y-8);
  const bodyAnchor = (169-artworkTop)/(art.y+art.height+8-artworkTop)*100;

  return (
    <div className="feedback-layer" aria-live="polite">
      {toast && (
        <div className={`realm-burst realm-burst--gathering${reduced?' is-reduced':''}`} key={`burst-${toast.id}`}
          style={{'--gather-color':theme.aura,'--gather-glow':theme.glow,'--gather-soft':theme.auraSoft} as React.CSSProperties}
          data-energy-preview={toast.id.startsWith('preview_') ? 'true' : undefined}>
          <EnergyGathering anchor={energyAnchor} color={theme.aura} reduced={reduced} />
          <div className="realm-burst__inner">
          <div className="energy-heading" aria-hidden="true"><span>气 引 八 荒</span><strong>天地归元</strong><i /></div>
          <div className="realm-burst__figure" style={{'--gather-body-y':`${bodyAnchor}%`} as React.CSSProperties}>
            {!reduced && <div className="energy-ground" aria-hidden="true"><i /><i /><i /></div>}
            <CultivatorAvatar
              framing="home"
              visual={visual}
              theme={theme}
              absorbKey={0}
              absorbMs={1}
              breakKey={null}
              breakKind={null}
              breakMs={0}
              ascended={ascended}
              reduced={reduced}
            />
            <span ref={energyAnchor} className="energy-anchor" aria-hidden="true" />
            {!reduced && <div className="energy-core" aria-hidden="true"><i /><span /></div>}
          </div>
          <div className="realm-burst__text">
            <span className="energy-gain-caption" aria-hidden="true">灵气入体 · 修为精进</span>
            <EnergyGain value={toast.expGain} reduced={reduced} />
            <span className="realm-burst__label" aria-hidden="true">
              {toast.id.startsWith('preview_') ? '效果预览 · 不增加经验' : toast.id.startsWith('focus_') ? '本轮专注，凝为修行' : <>{ACTIONS[toast.type].label} ·{' '}
              {ACTIONS[toast.type].board === 'body'
                ? ACTIONS[toast.type].caption
                : `${toast.words} ${ACTIONS[toast.type].unit}`}</>}
            </span>
            <span className="visually-hidden">{toast.id.startsWith('preview_')?'动画效果预览，不增加经验':`本次获得${toast.expGain}经验`}</span>
          </div>
          </div>
        </div>
      )}

      {overlay && overlay.promotion.kind === 'final' && (
        <div
          className={`breakthrough breakthrough--final${reduced ? ' is-reduced' : ''}`}
          key={`ov-${overlay.id}`}
          onClick={() => setOverlay(null)}
          role="status"
        >
          <div className="ultimate-rays" />
          <div className="ultimate-core" />
          <div className="ultimate-particles">
            {Array.from({ length: 18 }, (_, i) => (
              <span
                key={i}
                className="ultimate-particle"
                style={{ '--a': `${i * 20}deg`, '--i': i } as React.CSSProperties}
              />
            ))}
          </div>
          <div className="breakthrough__card">
            <span className="breakthrough__kicker">{info?.kicker}</span>
            <strong className="breakthrough__title">{info?.title}</strong>
            <span className="breakthrough__sub">{info?.sub}</span>
            <span className="breakthrough__tap">轻触关闭</span>
          </div>
        </div>
      )}

      {overlay && overlay.promotion.kind !== 'final' && (
        <div
          className={`breakthrough breakthrough--${overlay.promotion.kind}${reduced ? ' is-reduced' : ''}`}
          key={`ov-${overlay.id}`}
          role="status"
        >
          <div className="breakthrough__flash" />
          {overlay.promotion.kind === 'major' && <div className="breakthrough__rays" />}
          <div className="breakthrough__card">
            <span className="breakthrough__kicker">{info?.kicker}</span>
            <strong className="breakthrough__title">{info?.title}</strong>
            <span className="breakthrough__sub">{info?.sub}</span>
          </div>
        </div>
      )}
    </div>
  );
}
