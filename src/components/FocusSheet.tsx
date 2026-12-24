import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePresence } from "../hooks/usePresence";
import {
  FOCUS_MAX_MINUTES,
  FOCUS_EXP_PER_MINUTE,
} from "../domain/records";
import { useStudySettings } from "../hooks/useStudySettings";
import { CategoryCreator, CategoryManager } from "./StudyPreferences";
import { shiftDate } from "../domain/focusTime";
import { scheduledDay, validPlanStartTime, type DailyStudyPlan } from "../domain/studySettings";
import type { FocusPreset } from "../domain/focusSession";

type Props = {
  open: boolean;
  onClose: () => void;
} & ({
  onStart: (label: string, minutes: number, categoryId?: string) => void;
  onOpenPlans: () => void;
  preset?: FocusPreset;
  schedule?: undefined;
} | {
  schedule: {
    today: string;
    date: string;
    initial?: DailyStudyPlan;
    onSave: (plan: Omit<DailyStudyPlan, "id" | "updatedAt">) => void;
  };
  onStart?: undefined;
  onOpenPlans?: undefined;
  preset?: undefined;
});

const DURATIONS = [25, 45, 60, 90, 120, 180];

/**
 * 开始一次倒计时修炼：选择内容与时长。
 * 经验不让人手填，统一按「1 分钟 = 10 EXP」结算。
 */
export function FocusSheet({ open, onClose, onStart, onOpenPlans, schedule, preset }: Props) {
  const { settings } = useStudySettings();
  const categories = settings.categories
    .filter((c) => !c.archived)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const [picked, setPicked] = useState(schedule?.initial?.categoryId ?? "");
  const [managing, setManaging] = useState(false);
  const [adding, setAdding] = useState(false);
  const selected = categories.find((c) => c.id === picked);
  const [minutes, setMinutes] = useState(schedule?.initial?.minutes ?? DURATIONS[0]);
  const [title, setTitle] = useState(schedule?.initial?.title ?? "");
  const [date, setDate] = useState(schedule?.date ?? "");
  const [startTime, setStartTime] = useState(schedule?.initial?.startTime ?? "");
  const { mounted, closing } = usePresence(open, 260);

  useEffect(() => {
    if (open) {
      setManaging(false);
      setAdding(false);
      if (!schedule) {
        setPicked(preset?.categoryId ?? "");
        setMinutes(preset?.minutes ?? DURATIONS[0]);
      }
    }
    // Apply the last-used options only when the sheet is opened.
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setPicked((prev) =>
      categories.some((c) => c.id === prev) ? prev : (categories[0]?.id ?? ""),
    );
  }, [open, settings]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!mounted) return null;

  const gain = minutes * FOCUS_EXP_PER_MINUTE;
  const validPlan = schedule && title.trim() && scheduledDay(date, schedule.today) &&
    (!startTime || validPlanStartTime(startTime));

  const sheet = (
    <div
      className={`focus-sheet${closing ? " is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={schedule ? "设定日修炼计划" : "开始修炼"}
    >
      <button
        type="button"
        className="sheet__backdrop"
        aria-label="关闭"
        onClick={onClose}
      />
      <div className="sheet__panel focus-sheet__panel">
        <header className="fs-head">
          <span className="fs-head__seal" aria-hidden="true">
            修
          </span>
          <div className="fs-head__text">
            <h2 className="fs-head__title">{schedule ? "日修炼计划" : "入定修炼"}</h2>
            <p className="fs-head__sub">{schedule ? "预约一轮倒计时修炼" : "选择修炼内容与时长"}</p>
          </div>
          <button
            type="button"
            className="sheet__close"
            onClick={onClose}
            aria-label="关闭"
          >
            ✕
          </button>
        </header>

        <div className="focus-sheet__body">
        {onOpenPlans && (
          <div className="focus-sheet__choice">
            <span>普通修炼</span>
            <button type="button" className="study-link" onClick={onOpenPlans}>计划修炼 <span aria-hidden="true">›</span></button>
          </div>
        )}
        {schedule && (
          <section className="fs-block daily-plan-fields">
            <label className="daily-plan-fields__title">
              计划名称
              <input value={title} maxLength={24} onChange={e => setTitle(e.target.value)} placeholder="例如：复习错题" />
            </label>
            <label>
              修炼日期
              <select value={date} onChange={e => setDate(e.target.value)}>
                {["今天", "明天", "后天"].map((name, offset) => {
                  const day = shiftDate(schedule.today, offset);
                  return <option key={day} value={day}>{name} · {day.slice(5)}</option>;
                })}
              </select>
            </label>
            <div className="daily-plan-fields__time">
              <label htmlFor="plan-start-time">开始时间 <small>选填</small></label>
              <div className="daily-plan-fields__time-input">
                <input id="plan-start-time" type="time" value={startTime}
                  onChange={e => setStartTime(e.target.value)} aria-describedby="plan-start-note" />
                {startTime && <button type="button" className="study-link"
                  aria-label="清除开始时间" onClick={() => setStartTime("")}>清除</button>}
              </div>
            </div>
            <p className="daily-plan-fields__note" id="plan-start-note">到点后计划会变色提醒，由你手动开始。</p>
          </section>
        )}
        <div className="fs-orbit">
          <div className="fs-orbit__ring">
            <span className="fs-orbit__minutes">
              {minutes}<i>分钟</i>
            </span>
            <span className="focus-sheet__calc fs-orbit__exp">
              可得 {gain} EXP
            </span>
          </div>
          <span className="fs-orbit__caption">
            {selected ? `内容 · ${selected.name}` : "还没选内容"}
          </span>
        </div>

        <section className="fs-block">
          <div className="fs-block__head">
            <h3 className="fs-block__title">修炼内容</h3>
            <button type="button" className="fs-block__manage" aria-expanded={managing} onClick={()=>{setManaging(v=>!v);setAdding(false);}}>{managing ? "完成管理" : "管理分类"}</button>
          </div>
          <div className="focus-sheet__cats">
            {categories.map((category) => (
              <button
                key={category.id}
                type="button"
                className={`focus-chip${picked === category.id ? " is-on" : ""}`}
                onClick={() => setPicked(category.id)}
              >
                <i className="focus-chip__seal" aria-hidden="true" />
                {category.name}
              </button>
            ))}
            <button type="button" className="focus-chip focus-chip--add" aria-label="新增修炼分类" aria-expanded={adding} onClick={()=>{setAdding(v=>!v);setManaging(false);}}>＋</button>
          </div>
          {adding && <CategoryCreator onCancel={()=>setAdding(false)} onAdded={id=>{setPicked(id);setAdding(false);}} />}
          {managing && <CategoryManager />}
        </section>

        <section className="fs-block">
          <h3 className="fs-block__title">闭关时长</h3>
          <div className="focus-sheet__durations">
            {DURATIONS.map((m) => (
              <button
                key={m}
                type="button"
                className={`focus-chip focus-chip--time${minutes === m ? " is-on" : ""}`}
                onClick={() => setMinutes(m)}
              >
                {m} <small>分钟</small>
              </button>
            ))}
          </div>
          <input
            className="focus-range"
            type="range"
            min={DURATIONS[0]}
            max={FOCUS_MAX_MINUTES}
            step={5}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
            aria-label="自定义时长"
          />
        </section>

        <button
          type="button"
          className="focus-btn focus-btn--primary fs-start"
          disabled={!selected || Boolean(schedule && !validPlan)}
          onClick={() => {
            if (!selected) return;
            if (schedule && validPlan) {
              schedule.onSave({
                title: title.trim(), date, minutes, categoryId: selected.id, categoryName: selected.name,
                ...(startTime ? { startTime } : {}),
              });
            } else if (!schedule) {
              onStart(selected.name, minutes, selected.id);
            }
          }}
        >
          {schedule ? "保存日计划" : selected ? `入定 · ${minutes} 分钟` : "先选一项内容"}
        </button>
        <p className="fs-note">
          {schedule ? "到预约当天确认开始。倒计时结束自动完成并结算经验。" :
          <>每满 6 秒结算 1 EXP · 完成后休整 5 分钟</>}
        </p>
        </div>
      </div>
    </div>
  );
  return schedule ? createPortal(sheet, document.body) : sheet;
}
