import { MAJOR_ORDER, chineseNumber } from '../data/realms';
import type { LevelProgress } from '../domain/realm';

interface Props {
  progress: LevelProgress;
  /** 自增 key，用于重放「境界名闪动」 */
  flashKey: number;
}

export function RealmHeader({ progress, flashKey }: Props) {
  const { level, ascended } = progress;
  // 斗之气是入门，不占「第几境」；斗者第一境 … 斗帝第十境
  const majorIndex = Math.max(0, MAJOR_ORDER.indexOf(level.major));
  const tag = level.major === '斗之气' ? '入门' : `第${chineseNumber(majorIndex)}境`;

  return (
    <header className="realm-header">
      <div className="realm-major">
        <span className="realm-major__tag">{tag}</span>
        <span className="realm-major__name">{level.major}</span>
      </div>

      {level.stage && <div className="realm-stage">{level.stage}</div>}

      <h1 className={`realm-name${ascended ? ' is-ascended' : ''}`} key={flashKey}>
        <span className="realm-name__main">{level.name}</span>
        {level.detail && <span className="realm-name__detail">{level.detail}</span>}
      </h1>

      {ascended && <div className="ascend-badge">斗帝 · 万火归心</div>}
    </header>
  );
}
