import { OpenGlassFilter, OPEN_GLASS_DEFAULTS, isWebKitEngine } from 'openglass';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';

export interface TabItem {
  id: string;
  label: string;
}

interface Props {
  items: TabItem[];
  active: number;
  reduced: boolean;
  onChange: (index: number) => void;
}

interface Gesture {
  pointerId: number | null;
  phase: 'pressed' | 'following' | 'snapping' | 'released';
  pressedAt: number;
  startY: number;
  anchorX: number;
  anchorPosition: number;
  pointerX: number;
  step: number;
  position: number;
  target: number;
  velocity: number;
  acceleration: number;
  lastFrame: number | null;
  preview: number;
}

const OPTICAL_MARGIN = 24;
const PRESSED_HEIGHT = 64;
const LONG_PRESS_MS = 170;
const SNAP_DELAY_MS = 170;
const deform = ['top', 'right', 'bottom', 'left', 'corners', 'shift', 'rise', 'glint', 'spectrum', 'repaint'] as const;
const clamp = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(maximum, value));

export function TabBar({ items, active, reduced, onChange }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLSpanElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef<number | null>(null);
  const snapTimer = useRef<number | null>(null);
  const ignorePointerClick = useRef(false);
  const repaint = useRef(false);
  const [webKit] = useState(isWebKitEngine);
  const filterId = `tab-refraction-${useId().replace(/[^a-z0-9-]/gi, '')}`;
  const [width, setWidth] = useState(0);
  const [pressed, setPressed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const sideGrowth = Math.round(width * 0.13);
  const refraction = !reduced && width > 0;

  useLayoutEffect(() => {
    if (!dragging && track.current) {
      track.current.style.removeProperty('--glass-drag-x');
      for (const property of deform) track.current.style.removeProperty(`--glass-${property}`);
    }
  }, [dragging]);

  useLayoutEffect(() => {
    const measure = () => {
      if (lens.current) setWidth(lens.current.offsetWidth);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const opticalMaterial = useMemo(() => ({
    ...OPEN_GLASS_DEFAULTS,
    width: width + 2 * sideGrowth,
    height: PRESSED_HEIGHT,
    borderRadius: PRESSED_HEIGHT / 2,
    depth: 14,
    scale: 20,
    curvature: 2.4,
    splay: 1,
    dome: 0.21,
    chroma: 0.20,
    blur: 0,
  }), [width, sideGrowth]);

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    if (snapTimer.current !== null) window.clearTimeout(snapTimer.current);
  }, []);

  const follow = (time: number) => {
    frame.current = null;
    const movement = gesture.current;
    if (!movement || movement.phase === 'pressed' || !track.current) return;
    const distance = movement.target - movement.position;
    const settled = Math.abs(distance) < 0.25 &&
      Math.abs(movement.velocity) < 0.25 && Math.abs(movement.acceleration) < 0.25;
    if (reduced || settled) {
      movement.position = movement.target;
      movement.velocity = 0;
      movement.acceleration = 0;
      movement.lastFrame = null;
    } else {
      const elapsed = movement.lastFrame === null ? 1 : clamp((time - movement.lastFrame) / 16.67, 0.25, 2);
      movement.lastFrame = time;
      const previousVelocity = movement.velocity;
      const followingFinger = movement.phase === 'following';
      const stiffness = followingFinger ? 0.25 : 0.08;
      const damping = followingFinger ? 0.54 : 0.60;
      movement.velocity = (movement.velocity + distance * stiffness * elapsed) * Math.pow(damping, elapsed);
      const acceleration = (movement.velocity - previousVelocity) / elapsed;
      movement.acceleration += (acceleration - movement.acceleration) * 0.55;
      const overhang = Math.min(8, movement.step * 0.08);
      movement.position = clamp(movement.position + movement.velocity * elapsed, -overhang, (items.length - 1) * movement.step + overhang);
    }
    const style = track.current.style;
    style.setProperty('--glass-drag-x', `${movement.position}px`);
    if (movement.phase !== 'released') {
      const index = clamp(Math.round(movement.position / movement.step), 0, items.length - 1);
      if (index !== movement.preview) {
        movement.preview = index;
        setPreview(index);
      }
    }
    if (movement.lastFrame !== null && movement.phase !== 'released') {
      // Velocity carries the front edge forward. Acceleration moves the shoulders
      // and edge highlight first, so a reversal can bend the lens before it turns.
      const travel = clamp(movement.velocity / 23, -1, 1);
      const force = clamp(movement.acceleration / 6, -1, 1);
      const speed = Math.abs(travel);
      const pull = travel * 5 + force * 4;
      const shoulders = force * 3.5 - travel * 1.8;
      const squeeze = speed * 13;
      const leftRadius = PRESSED_HEIGHT / 2 + travel * 6 - force * 4;
      const rightRadius = PRESSED_HEIGHT / 2 - travel * 6 + force * 4;
      const bend = Math.max(speed, Math.abs(force));
      style.setProperty('--glass-left', `${squeeze + pull}px`);
      style.setProperty('--glass-right', `${squeeze - pull}px`);
      style.setProperty('--glass-top', `${-speed * 3 - shoulders}px`);
      style.setProperty('--glass-bottom', `${-speed * 3 + shoulders}px`);
      style.setProperty('--glass-corners', `${leftRadius + shoulders}px ${rightRadius - shoulders}px ${rightRadius + shoulders}px ${leftRadius - shoulders}px / ${50 + bend * 6}% ${50 - bend * 2}% ${50 + bend * 2}% ${50 - bend * 6}%`);
      style.setProperty('--glass-shift', `${pull}px`);
      style.setProperty('--glass-rise', `${shoulders}px`);
      style.setProperty('--glass-glint', `${50 + force * 40 - travel * 8}% ${34 - shoulders * 3}%`);
      style.setProperty('--glass-spectrum', String(Math.min(1, speed * 0.48 + Math.abs(force) * 0.63)));
    } else {
      // Held after a drag: keep the new position and return to the pressed shape.
      for (const property of deform) style.removeProperty(`--glass-${property}`);
    }
    if (webKit && !reduced) {
      repaint.current = !repaint.current;
      style.setProperty('--glass-repaint', repaint.current ? '0.9999' : '1');
    }
    if (movement.lastFrame !== null) frame.current = requestAnimationFrame(follow);
    else if (movement.phase === 'released') {
      gesture.current = null;
      setDragging(false);
    }
  };

  const begin = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0 || !lens.current) return;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    if (snapTimer.current !== null) window.clearTimeout(snapTimer.current);
    snapTimer.current = null;
    const track = event.currentTarget;
    const left = track.getBoundingClientRect().left + track.clientLeft + lens.current.offsetLeft;
    const position = lens.current.getBoundingClientRect().left - left;
    ignorePointerClick.current = false;
    gesture.current = {
      pointerId: event.pointerId,
      phase: 'pressed',
      pressedAt: event.timeStamp,
      startY: event.clientY,
      anchorX: event.clientX,
      anchorPosition: position,
      pointerX: event.clientX,
      step: (track.clientWidth - lens.current.offsetLeft * 2) / items.length,
      position,
      target: position,
      velocity: 0,
      acceleration: 0,
      lastFrame: null,
      preview: active,
    };
    setPressed(true);
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const movement = gesture.current;
    if (!movement || movement.pointerId !== event.pointerId) return;
    if (movement.phase === 'pressed') {
      const x = Math.abs(event.clientX - movement.anchorX);
      const y = Math.abs(event.clientY - movement.startY);
      const threshold = event.timeStamp - movement.pressedAt >= LONG_PRESS_MS ? 0.5 : 4;
      if (x < threshold || x < y) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.style.setProperty('--glass-drag-x', `${movement.position}px`);
      setDragging(true);
    } else if (movement.phase === 'snapping') {
      // Start from where the lens is now when a paused finger moves again.
      movement.anchorPosition = movement.position;
      movement.anchorX = movement.pointerX;
    }
    if (event.clientX === movement.pointerX) return;
    movement.phase = 'following';
    movement.pointerX = event.clientX;
    const { step } = movement;
    movement.target = clamp(movement.anchorPosition + event.clientX - movement.anchorX, 0, (items.length - 1) * step);
    if (snapTimer.current !== null) window.clearTimeout(snapTimer.current);
    snapTimer.current = window.setTimeout(() => {
      snapTimer.current = null;
      if (gesture.current !== movement || movement.phase !== 'following') return;
      movement.phase = 'snapping';
      movement.target = Math.round(movement.target / step) * step;
      if (frame.current === null) frame.current = requestAnimationFrame(follow);
    }, SNAP_DELAY_MS);
    if (frame.current === null) frame.current = requestAnimationFrame(follow);
  };

  const finish = (event: PointerEvent<HTMLDivElement>, commit = false) => {
    const movement = gesture.current;
    if (!movement || movement.pointerId !== event.pointerId) return;
    if (snapTimer.current !== null) window.clearTimeout(snapTimer.current);
    snapTimer.current = null;
    setPressed(false);
    setPreview(null);
    if (movement.phase === 'pressed') {
      gesture.current = null;
      setDragging(false);
      return;
    }
    const index = commit ? Math.round(movement.target / movement.step) : active;
    movement.pointerId = null;
    movement.phase = 'released';
    movement.target = index * movement.step;
    movement.velocity *= 0.4;
    if (commit) {
      ignorePointerClick.current = true;
      onChange(index);
    }
    if (frame.current === null) frame.current = requestAnimationFrame(follow);
  };

  return (
    <nav className="tabbar" aria-label="主导航">
      <div
        ref={track}
        className={`tabbar__track${pressed ? ' is-pressed' : ''}${dragging ? ' is-dragging' : ''}${refraction ? ' has-refraction' : ''}`}
        style={{
          '--glass-index': active,
          '--glass-count': items.length,
          '--glass-slot': `${width}px`,
          '--glass-press-side': `${sideGrowth || 12}px`,
          '--glass-press-height': `${PRESSED_HEIGHT}px`,
        } as CSSProperties}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={event => finish(event, true)}
        onPointerCancel={event => finish(event)}
        onLostPointerCapture={event => {
          // Touch starts with implicit capture on the label, then hands it to the track.
          if (event.target === event.currentTarget) finish(event);
        }}
        onPointerLeave={event => { if (gesture.current?.phase === 'pressed') finish(event); }}
      >
        <span className="tabbar__lens" aria-hidden="true" ref={lens}>
          <span className="tabbar__lens-inner">
            {refraction && <>
              <OpenGlassFilter id={filterId} material={opticalMaterial} margin={OPTICAL_MARGIN} />
              <span className="tabbar__refraction" style={{
                '--glass-margin': `${OPTICAL_MARGIN}px`,
                '--glass-filter': `url(#${filterId})`,
              } as CSSProperties}>
                <span className="tabbar__refraction-window">
                  <span className="tabbar__refraction-source" />
                </span>
              </span>
            </>}
          </span>
        </span>
        {items.map((item, index) => (
          <button
            key={item.id}
            type="button"
            data-nav={item.id}
            className={`tabbar__item${index === (preview ?? active) ? ' is-active' : ''}`}
            aria-current={index === active ? 'page' : undefined}
            onClick={event => {
              if (!ignorePointerClick.current || event.detail === 0) onChange(index);
            }}
          >
            <span className="tabbar__label">{item.label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
