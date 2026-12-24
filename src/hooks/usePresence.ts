import { useEffect, useRef, useState } from 'react';

/**
 * 让弹层在关闭时也留在 DOM 里一小会儿，好播完退场动画。
 * mounted = 是否还挂在页面上；closing = 正在播退场。
 */
export function usePresence(open: boolean, ms = 220): { mounted: boolean; closing: boolean } {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    setClosing(true);
    timer.current = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, ms);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [open, ms]);

  return { mounted, closing };
}
