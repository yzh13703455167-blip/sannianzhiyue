import { memo, useEffect, useRef, type RefObject } from "react";

const FRAME_MS = 1000 / 30;
const DRIFT_COUNT = 18;
const TAU = Math.PI * 2;

function makeMote(now = -3000) {
  return {
    x: (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.72),
    y: Math.random() * 0.9 - 0.52,
    phase: Math.random() * TAU,
    period: 23000 + Math.random() * 19000,
    size: 6 + Math.random() * 5,
    cool: Math.random() < 0.35,
    born: now,
    intake: null as { at: number; duration: number; bend: number } | null,
  };
}

function glow(rgb: string) {
  const sprite = document.createElement("canvas");
  sprite.width = sprite.height = 32;
  const ctx = sprite.getContext("2d")!;
  const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  gradient.addColorStop(0, "rgba(255, 249, 223, 1)");
  gradient.addColorStop(0.21, `rgba(${rgb}, 0.95)`);
  gradient.addColorStop(0.40, `rgba(${rgb}, 0.26)`);
  gradient.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 32, 32);
  return sprite;
}

export const FocusAmbientEnergy = memo(function FocusAmbientEnergy({ active, figure }: {
  active: boolean;
  figure: RefObject<HTMLDivElement>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const updatePlayback = useRef<(active: boolean) => void>();

  useEffect(() => {
    const canvas = canvasRef.current;
    const avatar = figure.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !avatar || !ctx) return;

    const warm = glow("234, 194, 112");
    const cool = glow("154, 187, 228");
    const motes = Array.from({ length: DRIFT_COUNT }, () => makeMote());
    let frame = 0;
    let lastFrame: number | null = null;
    let elapsed = 0;
    let nextIntake = 11000;
    let enabled = false;
    let width = 0, height = 0, targetX = 0, targetY = 0;

    function draw() {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      if (elapsed >= nextIntake) {
        const candidates = motes.filter((mote) => elapsed - mote.born > 3500);
        const count = Math.random() < 0.3 ? 2 : 1;
        for (let i = 0; i < count && candidates.length > 0; i++) {
          const [mote] = candidates.splice(Math.floor(Math.random() * candidates.length), 1);
          mote.intake = { at: elapsed + i * 1250, duration: 6800 + Math.random() * 1500, bend: 12 + Math.random() * 20 };
        }
        nextIntake = elapsed + 19000 + Math.random() * 9000;
      }

      const spreadX = Math.min(width * 0.45, 375);
      const spreadY = Math.min(height * 0.76, 530);
      for (let i = 0; i < motes.length; i++) {
        const mote = motes[i];
        const angle = elapsed / mote.period * TAU + mote.phase;
        let x = targetX + (mote.x + 0.075 * Math.sin(angle)) * spreadX;
        let y = targetY + (mote.y + 0.04 * Math.cos(angle * 0.8 + mote.phase)) * spreadY;
        let opacity = (0.39 + 0.16 * Math.sin(angle)) * Math.min(1, (elapsed - mote.born) / 2600);
        let size = mote.size;
        if (mote.intake && elapsed >= mote.intake.at) {
          const progress = (elapsed - mote.intake.at) / mote.intake.duration;
          if (progress >= 1) {
            motes[i] = makeMote(elapsed);
            continue;
          }
          // Keep the same drifting mote and gradually pull its orbit toward the body.
          const pull = progress * progress * (3 - 2 * progress);
          x += (targetX - x) * pull;
          y += (targetY - y) * pull - Math.sin(progress * Math.PI) * mote.intake.bend;
          opacity = (opacity + 0.29 * Math.sin(progress * Math.PI)) * Math.min(1, (1 - progress) / 0.22);
          size *= 1 + 0.32 * Math.sin(progress * Math.PI);
        }
        ctx.globalAlpha = opacity;
        ctx.drawImage(mote.cool ? cool : warm, x - size / 2, y - size / 2, size, size);
      }
      ctx.globalAlpha = 1;
    }

    function resize() {
      if (!canvas || !avatar || !ctx) return;
      const area = canvas.getBoundingClientRect();
      const body = avatar.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, 1.5);
      width = area.width;
      height = area.height;
      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(height * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      targetX = body.left - area.left + body.width * 0.51;
      targetY = body.top - area.top + body.height * 0.57;
      draw();
    }

    function tick(now: number) {
      if (lastFrame === null) lastFrame = now;
      const delta = now - lastFrame;
      if (delta >= FRAME_MS - 0.5) {
        elapsed += Math.min(delta, 100);
        lastFrame = now;
        draw();
      }
      frame = requestAnimationFrame(tick);
    }

    function syncPlayback() {
      cancelAnimationFrame(frame);
      lastFrame = null;
      if (enabled && document.visibilityState === "visible") frame = requestAnimationFrame(tick);
    }
    updatePlayback.current = (next) => {
      enabled = next;
      syncPlayback();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    observer.observe(avatar);
    document.addEventListener("visibilitychange", syncPlayback);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", syncPlayback);
      cancelAnimationFrame(frame);
      updatePlayback.current = undefined;
    };
  }, [figure]);

  useEffect(() => updatePlayback.current?.(active), [active]);

  return <canvas ref={canvasRef} className="fr-energy" aria-hidden="true" />;
});
