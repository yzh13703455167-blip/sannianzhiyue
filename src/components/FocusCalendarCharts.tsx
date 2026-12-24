import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { calendarFocus } from "../domain/focusStats";

function scaleFor(peak: number) {
  const target = Math.max(4, peak * 1.07) / 4;
  const power = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].find(value => value * power >= target)! * power;
  return { max: step * 4, ticks: [4, 3, 2, 1, 0].map(value => value * step) };
}

const minuteValue = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });

function Axis({ ticks }: { ticks: number[] }) {
  return <div className="calendar-chart__axis" aria-hidden="true">
    {ticks.map(value => <span key={value}>{minuteValue.format(value)}</span>)}
  </div>;
}

function YearTrend({ months, year }: {
  months: ReturnType<typeof calendarFocus>["months"];
  year: number;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const chart = useRef<HTMLCanvasElement>(null);
  const initialPosition = useRef("");
  const [edges, setEdges] = useState({ start: true, end: true });
  const { max, ticks } = scaleFor(Math.max(0, ...months.map(period => period.minutes)));
  const visible = Math.min(5, months.length);

  const measure = () => {
    const node = scroller.current;
    if (!node) return;
    const start = node.scrollLeft < 1;
    const end = node.scrollLeft >= node.scrollWidth - node.clientWidth - 1;
    setEdges(previous => previous.start === start && previous.end === end ? previous : { start, end });
  };

  useLayoutEffect(() => {
    const node = scroller.current, canvas = chart.current;
    if (!node || !canvas) return;
    const key = `${year}-${months.length}`;
    const atRight = initialPosition.current !== key;
    let wasAtRight = atRight || node.scrollLeft >= node.scrollWidth - node.clientWidth - 1;
    initialPosition.current = key;
    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const context = canvas.getContext("2d");
      if (!context) return;
      context.scale(canvas.width / width, canvas.height / height);
      const points = months.map((period, index) => [
        width * (index + 0.5) / months.length,
        height - 3 - (height - 6) * period.minutes / max,
      ] as const);
      const line = () => {
        context.moveTo(...points[0]!);
        for (const point of points.slice(1)) context.lineTo(...point);
      };
      const shade = context.createLinearGradient(0, 0, 0, height);
      shade.addColorStop(0, "rgba(112, 180, 255, 0.46)");
      shade.addColorStop(1, "rgba(112, 180, 255, 0.07)");
      context.beginPath();
      line();
      context.lineTo(points[points.length - 1]![0], height);
      context.lineTo(points[0]![0], height);
      context.closePath();
      context.fillStyle = shade;
      context.fill();
      context.beginPath();
      line();
      context.strokeStyle = "#8dc1ff";
      context.lineWidth = 2.4;
      context.lineJoin = "round";
      context.stroke();
      context.fillStyle = "#acd6ff";
      points.forEach(([x, y]) => {
        context.beginPath();
        context.arc(x, y, 3, 0, 2 * Math.PI);
        context.fill();
      });
      if (wasAtRight) node.scrollLeft = node.scrollWidth - node.clientWidth;
      measure();
    };
    const rememberPosition = () => {
      wasAtRight = node.scrollLeft >= node.scrollWidth - node.clientWidth - 1;
      measure();
    };
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    node.addEventListener("scroll", rememberPosition, { passive: true });
    return () => {
      resize.disconnect();
      node.removeEventListener("scroll", rememberPosition);
    };
  }, [year, months, max]);

  function move(direction: number) {
    const node = scroller.current;
    if (!node) return;
    node.scrollBy({ left: direction * node.clientWidth / visible, behavior: "smooth" });
  }

  return (
    <section className="panel calendar-chart" aria-labelledby="year-focus-title">
      <div className="panel__head">
        <h2 className="panel__title" id="year-focus-title">年度数据 · {year}</h2>
        {months.length > 5 && <div className="calendar-chart__navigation">
          <button type="button" onClick={() => move(-1)} disabled={edges.start} aria-label="查看更早月份">‹</button>
          <button type="button" onClick={() => move(1)} disabled={edges.end} aria-label="查看更新月份">›</button>
        </div>}
      </div>
      <span className="calendar-chart__unit">分钟</span>
      <div className="calendar-chart__layout">
        <Axis ticks={ticks} />
        <div ref={scroller} className="calendar-chart__scroll" role="region" tabIndex={0} aria-label={`${year} 年专注时长，可横向滑动`}>
          <div className="calendar-chart__year" style={{ width: `${months.length * 100 / visible}%` }}>
            <canvas ref={chart} aria-hidden="true" />
            <ol className="calendar-chart__months" style={{ "--period-count": months.length } as CSSProperties}>
              {months.map(period => <li key={period.label} title={`${period.label} · ${minuteValue.format(period.minutes)} 分钟`}>
                <span className="visually-hidden">{minuteValue.format(period.minutes)} 分钟，</span>
                {period.minutes > 0 && <span aria-hidden="true" className="calendar-chart__value" style={{ bottom: `max(28px, calc(25px + (${period.minutes / max}) * var(--calendar-height)))` }}>
                  {minuteValue.format(period.minutes)}
                </span>}
                <span className="calendar-chart__label">{period.label}</span>
              </li>)}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}

export function FocusCalendarCharts({ calendar }: { calendar: ReturnType<typeof calendarFocus> }) {
  const { year, month, weeks, months } = calendar;
  const scale = scaleFor(Math.max(...weeks.map(period => period.minutes)));
  return <>
    <section className="panel calendar-chart" aria-labelledby="month-focus-title">
      <div className="panel__head">
        <h2 className="panel__title" id="month-focus-title">月度数据 · {month} 月</h2>
      </div>
      <span className="calendar-chart__unit">分钟</span>
      <div className="calendar-chart__layout">
        <Axis ticks={scale.ticks} />
        <ol className="calendar-chart__weeks">
          {weeks.map(period => (
            <li key={period.label}>
              <div className="calendar-chart__bar-track">
                <div className="calendar-chart__bar" style={{ height: `${period.minutes / scale.max * 100}%` }} />
                <span className="calendar-chart__value" style={{ bottom: `${period.minutes / scale.max * 100}%` }}>
                  {minuteValue.format(period.minutes)}
                </span>
              </div>
              <span className="calendar-chart__label">{period.label}</span>
              <small>{period.range}</small>
            </li>
          ))}
        </ol>
      </div>
    </section>
    <YearTrend months={months} year={year} />
  </>;
}
