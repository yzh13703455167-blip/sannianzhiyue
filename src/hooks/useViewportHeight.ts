import { useEffect } from 'react';

/**
 * 让 App 的高度始终等于真正的可视区高度，并修掉 iOS 键盘收起后「窗口还停在矮高度」
 * 导致底部露出一大块黑的问题。
 *
 * 关键点：
 * 1. 高度取 innerHeight 与 visualViewport.height 的较大值。键盘收起后
 *    innerHeight / 100dvh 偶尔不恢复（还是键盘打开时的矮值），但 visualViewport
 *    一般是准的；键盘打开时取大也不会把界面压扁（输入框会被系统顶上来）。
 * 2. 键盘收起、切页、旋转、回到前台时都重新测量，并延迟再补测几次。
 * 3. 如果测出来还是矮的，就动一下 viewport meta —— WebKit 会因此重新算一次视口，
 *    效果类似「横屏再转回竖屏」（你发现的那个能自愈的动作）。
 */

const VIEWPORT_META = 'meta[name="viewport"]';

/** 读一下安全区（用一个不可见的探针） */
function readSafeTop(): number {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;left:-9999px;top:0;width:0;height:0;padding-top:env(safe-area-inset-top)';
  document.body.appendChild(probe);
  const v = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return v;
}

function readHeight(): number {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  return Math.max(window.innerHeight || 0, vv?.height ?? 0);
}

/** 轻推一下 viewport meta，逼 WebKit 重算视口（不改变缩放） */
function nudgeViewport() {
  const meta = document.querySelector<HTMLMetaElement>(VIEWPORT_META);
  if (!meta) return;
  const base = meta.getAttribute('content') ?? '';
  if (!base || base.includes('shrink-to-fit')) return;
  meta.setAttribute('content', `${base}, shrink-to-fit=no`);
  window.setTimeout(() => {
    if (meta.getAttribute('content')?.includes('shrink-to-fit')) {
      meta.setAttribute('content', base);
    }
  }, 400);
}

export function useViewportHeight() {
  useEffect(() => {
    const root = document.documentElement;
    let retry = 0;
    // 只在「添加到主屏幕」模式下推视口：浏览器里视口本来就比屏幕矮（工具栏占位），
    // 推了反而会闪。
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;

    const apply = () => {
      const h = readHeight();
      if (h > 0) root.style.setProperty('--app-h', `${Math.round(h)}px`);

      // iOS 26 家屏模式有个已知 bug：窗口高度比屏幕少一截（正好等于状态栏高度），
      // 那一截在屏幕最下面、网页画不到（WebKit #313800）。
      // 这种情况下 Home 条其实落在画不到的那一截里，底部就不用再留安全区了。
      const shortfall = window.screen.height - h;
      const safeTop = readSafeTop();
      const letterboxed =
        standalone && shortfall > 40 && Math.abs(shortfall - safeTop) <= 14;
      root.classList.toggle('is-letterboxed', letterboxed);
    };

    const sync = () => {
      apply();
      window.clearTimeout(retry);
      // 高度刚变的那一刻 iOS 可能还没算完，稍后再对一次
      retry = window.setTimeout(apply, 260);
    };

    /** 键盘收起后：先量；量出来还是矮的，就推一下视口再量 */
    const recover = () => {
      sync();
      for (const ms of [150, 450, 900]) {
        window.setTimeout(() => {
          apply();
          if (standalone && readHeight() < window.screen.height - 120) nudgeViewport();
        }, ms);
      }
    };

    apply();
    const raf = requestAnimationFrame(sync);
    const boot = [120, 320, 700].map((ms) => window.setTimeout(sync, ms));

    // 刚启动时 iOS 可能先给一个矮视口、过一会儿才恢复成整屏，而且不一定发 resize
    let ticks = 0;
    const poll = window.setInterval(() => {
      apply();
      ticks += 1;
      if (ticks >= 15) window.clearInterval(poll);
    }, 400);

    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    window.addEventListener('pageshow', sync);
    window.addEventListener('pointerdown', sync, { passive: true });
    window.addEventListener('focusout', recover);
    document.addEventListener('visibilitychange', sync);
    window.visualViewport?.addEventListener('resize', sync);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(retry);
      window.clearInterval(poll);
      boot.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      window.removeEventListener('pageshow', sync);
      window.removeEventListener('pointerdown', sync);
      window.removeEventListener('focusout', recover);
      document.removeEventListener('visibilitychange', sync);
      window.visualViewport?.removeEventListener('resize', sync);
    };
  }, []);
}
