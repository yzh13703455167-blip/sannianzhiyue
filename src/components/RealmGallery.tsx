import { useEffect, useMemo, useRef, useState } from 'react';
import { GALLERY_STAGES, unlockedCount } from '../data/realmGallery';
import { storiesForMajor, storyForLevel } from '../data/realmStories';
import { RealmStoryDialog } from './RealmStoryDialog';
import { REALMS } from '../data/realms';
import { RealmFigure } from './RealmFigure';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 当前境界在境界表里的索引 */
  levelIndex: number;
}

/** 极简挂锁：细金线，放在卡片右上角，不压人物 */
function LockGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="5.6" y="10.6" width="12.8" height="8.8" rx="2.2" />
      <path d="M8.7 10.6V8.3a3.3 3.3 0 0 1 6.6 0v2.3" />
      <circle cx="12" cy="14.6" r="1.05" fill="currentColor" stroke="none" />
      <path d="M12 15.4v1.6" />
    </svg>
  );
}

/**
 * 境界图鉴：从菜单打开，上下滑动看各阶段形态。
 * 已解锁的亮、未解锁的压暗并挂锁；点境界名翻阅对应的修炼回忆录。
 */
export function RealmGallery({ open, onClose, levelIndex }: Props) {
  const [storyId, setStoryId] = useState<string | null>(null);
  /** 按下位置：区分「滑动切换」和「点一下看介绍」 */
  const pressRef = useRef<{ x: number; y: number } | null>(null);
  const unlocked = useMemo(() => unlockedCount(levelIndex), [levelIndex]);
  const currentLevel = REALMS[levelIndex] ?? REALMS[0]!;

  useEffect(() => {
    if (!open) {
      setStoryId(null);
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (storyId) setStoryId(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, storyId, onClose]);

  if (!open) return null;

  return (
    <div className="gallery" role="dialog" aria-modal="true" aria-label="境界图鉴">
      {/* 关闭按钮与藏书阁保持同一位置：左上角圆形返回 */}
      <button type="button" className="corner-nav is-back gal-back" onClick={onClose} aria-label="关闭境界图鉴">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M14.5 5.8 8.3 12l6.2 6.2" />
        </svg>
      </button>
      <div className="gallery__float gallery__float--top">
        <div className="gal-glass gal-glass--title">
          <span className="gal-glass__title">境界图鉴</span>
          <span className="gal-glass__count">
            已解锁 {unlocked} / {GALLERY_STAGES.length}
          </span>
        </div>
      </div>

      <div className="gallery__rail">
        {GALLERY_STAGES.map((stage, i) => {
          const locked = i >= unlocked;
          return (
            <button
              type="button"
              className={`stage-card${locked ? ' is-locked' : ''}`}
              key={stage.id}
              data-stage={i}
              aria-label={`${stage.title}${locked ? '（未解锁）' : ''}，查看修炼回忆录`}
              onPointerDown={(event) => {
                pressRef.current = { x: event.clientX, y: event.clientY };
              }}
              onClick={(event) => {
                const press = pressRef.current;
                // 拖动过就只当滑动，不打开介绍
                if (
                  event.detail > 0 && press &&
                  (Math.abs(event.clientX - press.x) > 12 || Math.abs(event.clientY - press.y) > 12)
                ) {
                  return;
                }
                if (locked) return;
                const current = storyForLevel(currentLevel);
                setStoryId((current?.major === stage.major ? current : storiesForMajor(stage.major)[0])!.id);
              }}
            >
              <span className="stage-card__frame">
                <RealmFigure major={stage.major} muted={locked} />
                {locked && (
                  <span className="stage-card__lock" role="img" aria-label="未解锁">
                    <LockGlyph />
                  </span>
                )}
              </span>
              <span className="stage-card__body">
                <span className="stage-card__name">{stage.title}</span>
                <span className="stage-card__sub">{stage.subtitle}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="gallery__float gallery__float--bottom">
        <div className="gal-glass gal-glass--hint">点境界 · 翻阅回忆录 ｜ 上下滑动</div>
      </div>

      <RealmStoryDialog storyId={storyId} currentLevelIndex={levelIndex} onClose={() => setStoryId(null)} />

    </div>
  );
}
