import { useState } from 'react';
import { REALMS, type RealmLevel } from '../data/realms';
import { avatarFor } from '../domain/avatar';
import { themeForLevel } from '../domain/theme';
import { CultivatorAvatar } from './CultivatorAvatar';

/** 原图共十三种形态，半圣三个小级共用同一张白蓝形象。 */
const MAIN_FORMS = REALMS.filter((level, index) => {
  if (level.stage === '九转巅峰') {
    return REALMS.find((candidate) => candidate.stage === '九转巅峰')?.id === level.id;
  }
  return !REALMS.slice(0, index).some(
    (candidate) => candidate.major === level.major && candidate.stage === level.stage,
  );
});

type Scope = 'forms' | 'levels';

function titleFor(level: RealmLevel): string {
  if (level.stage === '半圣') return '半圣';
  if (level.stage === '九转巅峰') return '九转斗尊巅峰';
  return level.major;
}

function detailFor(level: RealmLevel): string {
  if (level.isFinal) return '终境';
  return [level.name, level.detail].filter(Boolean).join(' · ');
}

export function AvatarPreview() {
  const [scope, setScope] = useState<Scope>('forms');
  const levels = scope === 'forms' ? MAIN_FORMS : REALMS;

  return (
    <main className="avatar-preview">
      <header className="avatar-preview__header">
        <a className="avatar-preview__back" href={import.meta.env.BASE_URL}>← 修炼室</a>
        <h1>人物全境界预览</h1>
        <p>从斗之气到斗帝，向下浏览全部形态。</p>
      </header>

      <div className="avatar-preview__toolbar">
        <div className="avatar-preview__switch" role="group" aria-label="预览范围">
          <button type="button" aria-pressed={scope === 'forms'} onClick={() => setScope('forms')}>
            主要形态 · {MAIN_FORMS.length}
          </button>
          <button type="button" aria-pressed={scope === 'levels'} onClick={() => setScope('levels')}>
            全部等级 · {REALMS.length}
          </button>
        </div>
      </div>

      <p className="avatar-preview__count" aria-live="polite">
        共 {levels.length} 个{scope === 'forms' ? '形态' : '等级'}
      </p>

      <section className="avatar-preview__grid" aria-label="全部人物形态">
        {levels.map((level, index) => (
          <article className="avatar-preview-card" key={level.id} data-level-index={level.index}>
            <header className="avatar-preview-card__heading">
              <span className="avatar-preview-card__number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <h2>{titleFor(level)}</h2>
              <p>{detailFor(level)}</p>
            </header>
            <div className="avatar-preview-card__art">
              <CultivatorAvatar
                visual={avatarFor(level)}
                theme={themeForLevel(level)}
                pose="stand"
                absorbKey={0}
                absorbMs={1}
                breakKey={null}
                breakKind={null}
                breakMs={0}
                ascended={level.isFinal === true}
                reduced
              />
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}
