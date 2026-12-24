import { useEffect, useRef, useState } from 'react';

interface Props {
  /** entry：点开是菜单；back：从子页面返回 */
  mode: 'entry' | 'back';
  onEntry: () => void;
  onBack: () => void;
  /** 菜单里的「境界图鉴」 */
  onGallery?: () => void;
  /** 菜单里的「成就」 */
  onAchievements?: () => void;
  onAnnouncements?: () => void;
  onDebug?: () => void;
}

/** 藏书阁：飞檐 + 书架，简笔线条，和全局的金色描边风格一致 */
function LibraryGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="21"
      height="21"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M2.9 10.6c2.3.6 4-.1 5.1-1.3L12 5.2l4 4.1c1.1 1.2 2.8 1.9 5.1 1.3" />
      <path d="M6.3 12.9h11.4" />
      <path d="M7 12.9v6.3M17 12.9v6.3" />
      <path d="M4.7 19.4h14.6" />
      <path d="M9.4 15.4h5.2M9.4 17.3h5.2" />
    </svg>
  );
}

function BackGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M14.5 5.8 8.3 12l6.2 6.2" />
    </svg>
  );
}

/** 左上角常驻入口：平时点开是菜单（藏书阁 / 境界图鉴），进子页面后是返回 */
export function CornerNav({ mode, onEntry, onBack, onGallery, onAchievements, onAnnouncements, onDebug }: Props) {
  const isBack = mode === 'back';
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [open]);

  if (isBack) {
    return (
      <button type="button" className="corner-nav is-back" onClick={onBack} aria-label="返回">
        <BackGlyph />
      </button>
    );
  }

  return (
    <div className="corner-nav-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`corner-nav${open ? ' is-open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-label="打开菜单"
        aria-expanded={open}
        title="菜单"
      >
        <LibraryGlyph />
      </button>
      {open && (
        <div className="corner-menu" role="menu">
          {onAnnouncements && (
            <button type="button" className="corner-menu__item" role="menuitem" onClick={() => {
              setOpen(false);
              onAnnouncements();
            }}>
              <span className="corner-menu__seal" aria-hidden="true">告</span>
              公告
            </button>
          )}
          <button
            type="button"
            className="corner-menu__item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onEntry();
            }}
          >
            <span className="corner-menu__seal">藏</span>
            藏书阁
          </button>
          <button
            type="button"
            className="corner-menu__item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onGallery?.();
            }}
          >
            <span className="corner-menu__seal">鉴</span>
            境界图鉴
          </button>
          <button
            type="button"
            className="corner-menu__item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onAchievements?.();
            }}
          >
            <span className="corner-menu__seal">成</span>
            成就
          </button>
          {onDebug && <button type="button" className="corner-menu__item" role="menuitem" onClick={() => { setOpen(false); onDebug(); }}><span className="corner-menu__seal">试</span>调试工具</button>}
        </div>
      )}
    </div>
  );
}
