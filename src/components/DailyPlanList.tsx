import { useEffect, useState } from "react";
import { FOCUS_EXP_PER_MINUTE, localDateKey, type TrainRecord } from "../domain/records";
import { shiftDate } from "../domain/focusTime";
import { completedDailyPlanIds } from "../domain/focusSession";
import { dailyPlansForDate, scheduledDay, type DailyStudyPlan } from "../domain/studySettings";
import { randomId } from "../domain/cloud/local";
import { FocusSheet } from "./FocusSheet";
import { useStudySettings } from "../hooks/useStudySettings";

export function DailyPlanList({
  records, onStartPlan, editable = false, onManage,
}: {
  records: readonly TrainRecord[];
  onStartPlan: (id: string) => void;
  editable?: boolean;
  onManage?: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  const localNow = new Date(now);
  const today = localDateKey(localNow);
  const clock = localNow.toTimeString().slice(0, 5);
  useEffect(() => {
    let timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      timer = window.setTimeout(refresh, 60_000 - current % 60_000);
    };
    refresh();
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const { settings, update } = useStudySettings();
  const [pickedDate, setPickedDate] = useState(today);
  const date = scheduledDay(pickedDate, today) ? pickedDate : today;
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<DailyStudyPlan | "new" | null>(null);
  const completed = completedDailyPlanIds(records);
  const plans = dailyPlansForDate(settings.dailyPlans, date);
  const finishedCount = plans.filter(plan => completed.has(plan.id)).length;

  function store(plan: DailyStudyPlan) {
    update(current => ({
      ...current,
      dailyPlans: [...(current.dailyPlans ?? []).filter(entry => entry.id !== plan.id), plan],
    }));
  }

  return (
    <>
      <section className="panel daily-plans" aria-labelledby="daily-plans-title">
        <div className="panel__head">
          <h2 className="panel__title" id="daily-plans-title">日修炼计划</h2>
          {editable && <button className="study-link" type="button" onClick={() => setEditing("new")}>＋ 新增计划</button>}
          {onManage && <button className="study-link" type="button" onClick={onManage}>安排计划</button>}
        </div>
        <div className="daily-plans__days" role="group" aria-label="计划日期">
          {["今天", "明天", "后天"].map((label, offset) => {
            const day = shiftDate(today, offset);
            return <button
              type="button"
              className={`focus-chip${date === day ? " is-on" : ""}`}
              key={day}
              aria-pressed={date === day}
              onClick={() => { setPickedDate(day); setPickedId(null); }}
            >{label}<small>{day.slice(5)}</small></button>;
          })}
        </div>
        <div className="daily-plans__list-head">
          <h3 className="daily-plans__heading">{date === today ? "今日计划" : date === shiftDate(today, 1) ? "明日计划" : "后日计划"}</h3>
          {plans.length > 0 && <span>{date === today ? `已完成 ${finishedCount} / ${plans.length}` : `${plans.length} 项计划`}</span>}
        </div>
        {plans.length === 0 ? <p className="study-help">当天还没有安排。</p> : (
          <ul className="daily-plans__list">
            {plans.map(plan => {
              const done = completed.has(plan.id);
              const due = !done && date === today && Boolean(plan.startTime && plan.startTime <= clock);
              const category = settings.categories.find(item => item.id === plan.categoryId)?.name ?? plan.categoryName;
              return (
                <li className="daily-plan-row" key={plan.id} data-completed={done} data-due={due}>
                  <div className="daily-plan-row__time">
                    {plan.startTime ? <time dateTime={`${plan.date}T${plan.startTime}`}>{plan.startTime}</time> : "未设时间"}
                  </div>
                  <div className="daily-plan-row__text">
                    <strong>{plan.title}</strong>
                    <small>{category} · {plan.minutes} 分钟</small>
                  </div>
                  <span className="daily-plan-row__state">{done ? "已完成" : due ? "已到时间" : "待开始"}</span>
                  {!done && (editable || date === today) && (
                    <div className="daily-plan-row__actions">
                      {editable && <>
                        <button type="button" className="study-link" onClick={() => setEditing(plan)}>编辑</button>
                        <button type="button" className="study-link" onClick={() => {
                          if (window.confirm(`移除「${plan.title}」？`)) store({ ...plan, removed: true, updatedAt: Date.now() });
                        }}>移除</button>
                      </>}
                      {date === today && <button
                        type="button"
                        className="btn"
                        aria-pressed={pickedId === plan.id}
                        onClick={() => setPickedId(plan.id)}
                      >{pickedId === plan.id ? "已选" : "选择"}</button>}
                    </div>
                  )}
                  {!done && date === today && pickedId === plan.id && (
                    <div className="daily-plans__confirm">
                      <span>{plan.minutes} 分钟 · {plan.minutes * FOCUS_EXP_PER_MINUTE} EXP</span>
                      <button type="button" className="btn btn--primary" onClick={() => onStartPlan(plan.id)}>确认开始</button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {editing && <FocusSheet
        open
        onClose={() => setEditing(null)}
        schedule={{
          today,
          date: editing === "new" ? date : editing.date,
          initial: editing === "new" ? undefined : editing,
          onSave: plan => {
            if (!scheduledDay(plan.date, localDateKey())) return;
            const now = Date.now();
            store({ ...plan, id: editing === "new" ? randomId("dayplan") : editing.id, updatedAt: now });
            setPickedDate(plan.date);
            setPickedId(null);
            setEditing(null);
          },
        }}
      />}
    </>
  );
}
