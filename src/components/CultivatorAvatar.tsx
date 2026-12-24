import type { AvatarVisual } from '../domain/avatar';
import type { RealmTheme } from '../domain/theme';
import { REALM_CHART_ARTWORK } from './realmChartArtwork';

interface Props {
  visual: AvatarVisual;
  theme: RealmTheme;
  /** 每次点击 +1，用于重放「光点入体」 */
  absorbKey: number;
  /** 每次点击的动画时长（毫秒），光点要在这段时间内持续被吸入 */
  absorbMs: number;
  /** 突破时变化，用于重放「破而后立」 */
  breakKey: string | null;
  /** 突破档位，决定破而后立的力度 */
  breakKind: 'level' | 'stage' | 'major' | 'final' | null;
  /** 破而后立的总时长（毫秒） */
  breakMs: number;
  ascended: boolean;
  reduced: boolean;
  /** 点人物时触发（打开境界图鉴） */
  onOpen?: () => void;
  /** 保留调用兼容；人物始终使用原图形象，不按上下文生成新姿势。 */
  pose?: 'stand' | 'sit';
  /** 首页收紧原画布上方的透明留白，其余场景保持统一预览画布。 */
  framing?: 'standard' | 'home';
}

/** 吸收光点：固定分布，避免每帧抖动 */
const ABSORB_MOTES = Array.from({ length: 26 }, (_, i) => {
  const golden = (i * 137.508) % 360; // 黄金角，分布均匀
  return {
    angle: golden,
    delay: ((i * 37) % 70) / 100, // 0..0.7 的相位，铺满整个时长
    size: 2 + ((i * 7) % 3),
    radius: 96 + ((i * 13) % 34),
  };
});

/** 破碎碎片的方向与外形 */
const SHARDS = Array.from({ length: 18 }, (_, i) => {
  const angle = (360 / 18) * i + (i % 3) * 7;
  const dist = 60 + ((i * 29) % 70);
  return {
    angle,
    dist,
    rot: -40 + ((i * 53) % 80),
    delay: (i % 5) * 0.026,
    size: 7 + ((i * 11) % 9),
  };
});

/** Displays the user-provided realm artwork directly; only generic interaction feedback is retained. */
export function CultivatorAvatar({ visual, theme, absorbKey, absorbMs, breakKey, breakKind, breakMs, ascended, reduced, onOpen, pose = 'stand', framing = 'standard' }: Props) {
  const art = REALM_CHART_ARTWORK[visual.artwork];
  const source = `${import.meta.env.BASE_URL}${art.file}`;
  const { power, motif, outfit } = visual;
  const top = framing === 'home' ? Math.max(0, art.y - 8) : 0;
  const height = framing === 'home' ? art.y + art.height + 8 - top : 300;

  return (
    <div
      className={`avatar-stage${ascended ? ' is-ascended' : ''}${reduced ? ' is-reduced' : ''}${breakKey ? ' is-breaking' : ''}${onOpen ? ' is-openable' : ''}`}
      data-pose={pose} data-motif={motif} data-outfit={outfit} data-artwork={visual.artwork} data-art-source="realm-chart" data-framing={framing}
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
      aria-label={onOpen ? '查看当前境界修炼回忆录' : undefined}
      onClick={onOpen}
      onKeyDown={onOpen ? (event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(); }
      } : undefined}
      style={{ '--aura': theme.aura, '--aura-soft': theme.auraSoft, '--aura-glow': theme.glow, '--power': power.toFixed(3), '--absorb-ms': `${absorbMs}ms`, '--break-ms': `${breakMs}ms`, ...(framing === 'home' ? { aspectRatio: `240 / ${height}` } : {}) } as React.CSSProperties}
    >
      <div className="avatar-body" key={breakKey ?? 'still'}>
        <svg className="avatar-svg" viewBox={`0 ${top} 240 ${height}`} role="img" aria-label={`${art.label}修炼形象`}>
          <image className="av-realm-chart-image" href={source} x={art.x} y={art.y} width={art.width} height={art.height} preserveAspectRatio="xMidYMid meet" />
        </svg>
      </div>
      {/* 光点入体 */}
      {absorbKey > 0 && !reduced && (
        <div className="avatar-absorb" key={`absorb-${absorbKey}`} aria-hidden="true">
          {ABSORB_MOTES.map((m, i) => (
            <span
              key={i}
              className="absorb-mote"
              style={
                {
                  '--a': `${m.angle}deg`,
                  '--r': `${m.radius}px`,
                  '--d': `${m.delay}`,
                  '--s': `${m.size}px`,
                } as React.CSSProperties
              }
            />
          ))}
          <span className="absorb-core" />
        </div>
      )}

      {/* 破而后立 */}
      {breakKey && !reduced && (
        <div
          className={`avatar-break avatar-break--${breakKind ?? 'level'}`}
          key={`break-${breakKey}`}
          aria-hidden="true"
        >
          <div className="break-flash" />
          <div className="break-ring" />
          <div className="break-ring break-ring--late" />
          <div className="break-shards">
            {SHARDS.map((s, i) => (
              <span
                key={i}
                className="shard"
                style={
                  {
                    '--a': `${s.angle}deg`,
                    '--dist': `${s.dist}px`,
                    '--rot': `${s.rot}deg`,
                    '--delay': `${s.delay}s`,
                    '--size': `${s.size}px`,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>
        </div>
      )}

    </div>
  );
}
