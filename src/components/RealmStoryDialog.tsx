import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MAJOR_ORDER, REALMS, chineseNumber } from '../data/realms';
import { REALM_STORIES, storyForLevel } from '../data/realmStories';
import { narrativeForLevel } from '../data/storyNarratives';
import { imagesForLevel, realmStoryLabel, readableLevelIndex } from '../data/storyImages';
import { StoryMedia } from './StoryMedia';
import { stageForLevel } from '../data/realmGallery';
import { usePresence } from '../hooks/usePresence';
import { usePublishedMemoir } from '../hooks/usePublishedMemoir';

interface Props {
  storyId: string | null;
  currentLevelIndex: number;
  onClose: () => void;
}

/** 传记卡片只负责阅读，不修改经验、境界或存档。 */
export function RealmStoryDialog({ storyId, currentLevelIndex, onClose }: Props) {
  const [selectedIndex, setSelectedIndex] = useState(currentLevelIndex);
  const [imageIndex,setImageIndex] = useState(0);
  const selectLevel = (index:number) => {setSelectedIndex(index);setImageIndex(0);};
  const { mounted, closing } = usePresence(storyId !== null, 180);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const scrollRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!storyId) return;
    const current = storyForLevel(REALMS[currentLevelIndex] ?? REALMS[0]!);
    const requested = storyId === 'current' || storyId === current?.id ? currentLevelIndex : REALM_STORIES.find(item=>item.id===storyId)?.startIndex ?? currentLevelIndex;
    setSelectedIndex(readableLevelIndex(requested,currentLevelIndex));
    setImageIndex(0);
  }, [storyId,currentLevelIndex]);
  useEffect(() => {
    if (!mounted) return;
    const dialog = dialogRef.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (dialog && !dialog.open) dialog.showModal();
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      dialog?.close();
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [mounted]);
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [selectedIndex]);
  const index = readableLevelIndex(selectedIndex,currentLevelIndex);
  const level = REALMS[index]!;
  const {content:published,status:memoirStatus,retry:retryMemoir} = usePublishedMemoir(storyId ? level.id : null);
  if (!mounted) return null;
  const story = storyForLevel(level);
  const images = published?.images ?? imagesForLevel(level).map(image=>({src:image.src,fallbackSrc:image.fallbackSrc,alt:image.caption}));
  const original = narrativeForLevel(level);
  const narrative = published && original ? {
    ...original, title:published.title, paragraphs:published.body.split(/\n\s*\n/),
    quote:published.quote, quoteSpeaker:published.speaker,
  } : original;
  const insight = published?.insight ?? story?.insight;
  const previous = REALMS[index-1], next = index < currentLevelIndex ? REALMS[index+1] : undefined;
  const isCurrent = index === currentLevelIndex;
  const halfSaint = level.stage === '半圣';
  const volume = MAJOR_ORDER.indexOf(level.major);
  const volumeName = volume === 0 ? '序卷' : `第${chineseNumber(volume)}卷`;
  const stage = stageForLevel(level);

  return createPortal(
    <dialog
      ref={dialogRef}
      className={`story-dialog${closing ? ' is-closing' : ''}`}
      aria-labelledby="realm-story-level"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => {
        if (event.key !== 'Tab') return;
        const dialog = event.currentTarget;
        const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), summary, [href], [tabindex="0"]')];
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (!first || !last) return;
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <article ref={scrollRef} className="story-card" data-story-id={story?.id ?? "opening"} data-level-index={index}>
        <header className="story-card__header">
          <h2 className="story-card__level" id="realm-story-level">{realmStoryLabel(level)}</h2>
          <button ref={closeRef} type="button" className="story-card__close" aria-label="关闭修炼回忆录" onClick={onClose}>
            <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
          </button>
        </header>
        <div className={`story-card__content${images.length?'':' is-without-image'}`}>
          <StoryMedia key={`media-${level.id}`} images={images} index={imageIndex} onSelect={setImageIndex} imageAlt={`${realmStoryLabel(level)}修炼回忆配图`} />
          <div className="story-card__eyebrow">
            <span>修炼回忆录 · {volumeName}</span>
            {isCurrent && <span className="story-card__current">{halfSaint ? '当前衔接篇' : '当前境界'}</span>}
            {story?.status === 'transition' && <span className="story-card__transition">过渡篇</span>}
          </div>
          {narrative && <>
          <h2 className="story-card__title" id="realm-story-title">{narrative.title}</h2>
          <p className="story-card__place">{narrative.place}</p>
          {memoirStatus === 'loading' && <p className="story-card__place" role="status">正在读取云端更新…</p>}
          {memoirStatus === 'failed' && <div className="story-card__place">
            <span role="status">云端暂未加载，当前显示本地内容。</span>{' '}
            <button type="button" className="study-link" onClick={retryMemoir}>重新读取</button>
          </div>}
          {narrative.quote && <blockquote className="story-card__quote"><p>“{narrative.quote}”</p><cite>—— {narrative.quoteSpeaker && `${narrative.quoteSpeaker} · `}动漫对白</cite></blockquote>}
          <div className="story-card__summary" aria-live="polite" aria-atomic="true">{narrative.paragraphs.map((paragraph,i)=><p key={i}>{paragraph}</p>)}</div>
          {insight && <section className="story-card__insight" aria-label="修炼感悟">
            <h3>修炼感悟</h3>
            <p>“{insight}”</p>
          </section>}
          </>}
          {story?.sharedContext&&<details className="story-card__setting" key={`shared-${level.id}`}>
            <summary>前后经历</summary>
            <p>{story.sharedContext}</p>
          </details>}
          <details className="story-card__setting" key={`setting-${level.id}`}>
            <summary>{stage.title} · 境界设定</summary>
            <p>{stage.intro}</p>
          </details>
          <label className="story-card__jump">已解锁境界
            <select aria-label="选择已解锁境界" value={index} onChange={event=>selectLevel(readableLevelIndex(Number(event.target.value),currentLevelIndex))}>
              {REALMS.slice(0,currentLevelIndex+1).map(item=><option key={item.id} value={item.index}>{realmStoryLabel(item)}{item.index===currentLevelIndex?' · 当前':''}</option>)}
            </select>
          </label>
          <nav className="story-card__nav" aria-label="经历翻页">
            <button type="button" className="story-card__prev" disabled={!previous} onClick={()=>previous&&selectLevel(previous.index)}>
              <span>{previous?'← 上一境界':'修炼起点'}</span><b>{previous?realmStoryLabel(previous):'斗之气一段'}</b>
            </button>
            <span className="story-card__page">{index+1} / {currentLevelIndex+1}</span>
            <button type="button" className="story-card__next" disabled={!next} onClick={()=>next&&selectLevel(next.index)}>
              <span>{next?'下一境界 →':level.isFinal?'修炼终境':'待突破后解锁'}</span><b>{next?realmStoryLabel(next):'已至当前境界'}</b>
            </button>
          </nav>
          {!isCurrent&&<button type="button" className="story-card__return" onClick={()=>selectLevel(currentLevelIndex)}>回到当前境界 · {realmStoryLabel(REALMS[currentLevelIndex]!)}</button>}

        </div>
      </article>
    </dialog>, document.body,
  );
}
