import { useEffect, useRef, useState, type RefObject } from 'react';

export const ENERGY_GATHER_MS = 4200;
export const ENERGY_REDUCED_MS = 900;

interface Props {
  anchor: RefObject<HTMLSpanElement>;
  color: string;
  reduced: boolean;
}

/** Transient feedback only: no artwork changes, timers, or experience writes. */
export function EnergyGathering({ anchor, color, reduced }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reduced) return;
    const canvas = canvasRef.current, field = fieldRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !field || !ctx) return;
    let frame = 0, width = 0, height = 0, cx = 0, cy = 0, lastFrame = -Infinity;
    const started = performance.now();
    const colors = [color, '#e6c77e', '#94dfdf'];
    const sprites = colors.map(tint => {
      const sprite = document.createElement('canvas');
      sprite.width = sprite.height = 40;
      const brush = sprite.getContext('2d')!;
      const glow = brush.createRadialGradient(20,20,0,20,20,20);
      glow.addColorStop(0,'#ffffff');
      glow.addColorStop(.12,'#fff6dc');
      glow.addColorStop(.3,tint+'b3');
      glow.addColorStop(1,tint+'00');
      brush.fillStyle = glow;
      brush.fillRect(0,0,40,40);
      return sprite;
    });
    const measure = () => {
      const rect = field.getBoundingClientRect();
      width = rect.width; height = rect.height;
      if (!width || !height) return;
      // Limit backing-store cost on high-DPI phones. No WebGL or large blur filters.
      const dpr = Math.min(window.devicePixelRatio || 1,1.5);
      canvas.width = Math.round(width*dpr); canvas.height = Math.round(height*dpr);
      ctx.setTransform(dpr,0,0,dpr,0,0);
      const core = anchor.current?.getBoundingClientRect();
      cx = core ? core.left+core.width/2-rect.left : width/2;
      cy = core ? core.top+core.height/2-rect.top : height*.46;
      field.style.setProperty('--gather-x',`${cx}px`);
      field.style.setProperty('--gather-y',`${cy}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(field);
    if (anchor.current?.parentElement) observer.observe(anchor.current.parentElement);
    measure();
    const point = (angle:number,radius:number,t:number,ellipse=1) => {
      const radiusNow = radius*Math.pow(1-t,1.65);
      const turn = angle+t*2.3;
      return [cx+Math.cos(turn)*radiusNow,cy+Math.sin(turn)*radiusNow*ellipse] as const;
    };
    const draw = (now:number) => {
      const elapsed = now-started;
      if (elapsed >= ENERGY_GATHER_MS || document.visibilityState === 'hidden') return;
      frame = requestAnimationFrame(draw);
      if (now-lastFrame<1000/30) return;
      lastFrame=now;
      ctx.clearRect(0,0,width,height);
      const scene = Math.min(1,elapsed/500)*Math.min(1,(ENERGY_GATHER_MS-elapsed)/500);
      ctx.globalCompositeOperation='lighter';
      // Distant pinpoints establish the space before the streams begin.
      for(let i=0;i<38;i++) {
        const x=((i*173+31)%997)/997*width,y=((i*277+53)%991)/991*height;
        ctx.globalAlpha=scene*(.12+.15*(1+Math.sin(i+elapsed*.0015)));
        ctx.fillStyle=i%3?'#d1d9df':'#f5d698';
        ctx.fillRect(x,y,i%5===0?1.5:1,i%5===0?1.5:1);
      }
      // Broad, curved current-lines follow the same inward spiral as the motes.
      const surge=Math.max(0,Math.sin(Math.min(1,elapsed/3100)*Math.PI));
      for(let arm=0;arm<8;arm++) {
        const angle=arm*Math.PI/4+elapsed*.00014;
        const radius=Math.hypot(width,height)*.61;
        ctx.beginPath();
        for(let step=0;step<=32;step++) {
          const t=.05+step/32*.91;
          const [x,y]=point(angle,radius,t,.74);
          if(step===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
        }
        ctx.strokeStyle=colors[arm%3]!;
        ctx.globalAlpha=scene*surge*.12;ctx.lineWidth=arm%2?2.6:1.2;ctx.stroke();
      }
      const count=width<600?64:92;
      for(let i=0;i<count;i++) {
        const delay=180+(i*83)%1750,life=1100+(i*41)%600;
        const t=(elapsed-delay)/life;
        if(t<=0||t>=1)continue;
        const angle=i*2.39996323;
        const radius=Math.max(width*.65,height*.57)*( .85+(i%7)*.045);
        const [x,y]=point(angle,radius,t,.81);
        const alpha=scene*Math.min(1,t*7)*Math.min(1,(1-t)*9);
        ctx.beginPath();
        for(let tail=0;tail<=8;tail++) {
          const p=Math.max(0,t-.085+tail/8*.085);
          const [tx,ty]=point(angle,radius,p,.81);
          if(tail===0)ctx.moveTo(tx,ty);else ctx.lineTo(tx,ty);
        }
        ctx.lineCap='round';ctx.lineWidth=i%5===0?1.8:.8;
        ctx.strokeStyle=colors[i%3]!;ctx.globalAlpha=alpha*.65;ctx.stroke();
        const size=i%6===0?30:15+(i%3)*4;
        ctx.globalAlpha=alpha;ctx.drawImage(sprites[i%3]!,x-size/2,y-size/2,size,size);
      }
      ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
    };
    frame=requestAnimationFrame(draw);
    return ()=>{cancelAnimationFrame(frame);observer.disconnect();};
  },[anchor,color,reduced]);

  return <div ref={fieldRef} className={`energy-field${reduced?' is-reduced':''}`} aria-hidden="true">
    {!reduced && <>
      <div className="energy-field__heaven" />
      <div className="energy-field__mist energy-field__mist--left" />
      <div className="energy-field__mist energy-field__mist--right" />
      <canvas ref={canvasRef} className="energy-field__canvas" />
      <i className="energy-field__wave" /><i className="energy-field__wave energy-field__wave--late" />
    </>}
  </div>;
}

/** Visual counter is isolated from screen-reader announcements and saved progress. */
export function EnergyGain({value,reduced}:{value:number;reduced:boolean}) {
  const [shown,setShown]=useState(reduced?value:0);
  useEffect(()=>{
    if(reduced){setShown(value);return;}
    let frame=0;
    const start=performance.now();
    const tick=(now:number)=>{
      const t=Math.max(0,Math.min(1,(now-start-1450)/950));
      setShown(Math.round(value*(1-Math.pow(1-t,3))));
      if(t<1)frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[value,reduced]);
  return <span className="realm-burst__gain" aria-hidden="true">+{shown.toLocaleString()} <small>EXP</small></span>;
}
