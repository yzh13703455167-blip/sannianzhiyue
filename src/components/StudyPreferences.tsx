import { useState } from "react";
import { useStudySettings } from "../hooks/useStudySettings";
import {
  calendarDaysBetween,
  goalProgress,
  planProgress,
  type StudyCategory,
  type StudyPlan,
} from "../domain/studySettings";
import { shiftDate } from "../domain/focusTime";
import type { TrainRecord } from "../domain/records";
import { useDayKey } from "../hooks/useDayKey";
import { randomId } from "../domain/cloud/local";

/** 管理只负责改名、排序和删除；新增入口独立放在分类末尾。 */
export function CategoryManager() {
  const { settings, update } = useStudySettings();
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const sorted = settings.categories.filter(c => !c.archived).sort((a,b) => a.order-b.order || a.id.localeCompare(b.id));
  const deleted = settings.categories.filter(c => c.archived);
  const move = (category: StudyCategory, direction: number) => {
    const index = sorted.findIndex(c => c.id === category.id);
    if (!sorted[index + direction]) return;
    const order = [...sorted];
    [order[index],order[index + direction]] = [order[index + direction]!,order[index]!];
    const now = Date.now();
    update(s => ({...s, categories:s.categories.map(c => {
      const position = order.findIndex(x => x.id === c.id);
      return position < 0 ? c : {...c,order:position,updatedAt:now};
    })}));
  };
  const archive = (id: string, archived: boolean) => update(s => ({...s,categories:s.categories.map(c => c.id===id ? {...c,archived,order:archived?c.order:Math.max(-1,...s.categories.map(x=>x.order))+1,updatedAt:Date.now()} : c)}));
  const rename = () => {
    const value = name.trim();
    if (!value) { setError("请填写分类名称"); return; }
    if (settings.categories.some(c => c.id !== editing && c.name === value)) {setError("这个分类已经存在"); return;}
    update(s => ({...s,categories:s.categories.map(c => c.id===editing ? {...c,name:value,aliases:[...new Set([...c.aliases,c.name])],updatedAt:Date.now()} : c)}));
    setEditing(null);setName("");setError("");
  };
  return <div className="study-manage fs-category-manager" aria-label="管理修炼分类">
    <p className="study-help">调整顺序或删除分类，历史修炼记录会保留。</p>
    <ul className="category-list">{sorted.map((c,i) => <li key={c.id}>
      <span>{c.name}</span><div>
        <button type="button" aria-label={`上移${c.name}`} disabled={i===0} onClick={()=>move(c,-1)}>↑</button>
        <button type="button" aria-label={`下移${c.name}`} disabled={i===sorted.length-1} onClick={()=>move(c,1)}>↓</button>
        <button type="button" onClick={()=>{setEditing(c.id);setName(c.name);setError("");}}>改名</button>
        <button type="button" aria-label={`删除${c.name}`} onClick={()=>archive(c.id,true)}>删除</button>
      </div>
    </li>)}</ul>
    {editing && <form className="study-form-row" onSubmit={e=>{e.preventDefault();rename();}}>
      <input aria-label="修改分类名称" maxLength={24} value={name} onChange={e=>setName(e.target.value)} autoFocus />
      <button type="submit" className="btn btn--primary">保存</button>
      <button type="button" className="btn" onClick={()=>{setEditing(null);setError("");}}>取消</button>
    </form>}
    {error && <p role="alert" className="study-help">{error}</p>}
    {deleted.length>0 && <details className="fs-deleted-categories"><summary>已删除分类 · {deleted.length}</summary><ul className="category-list">{deleted.map(c=><li key={c.id}><span>{c.name}</span><button type="button" onClick={()=>archive(c.id,false)}>恢复</button></li>)}</ul></details>}
  </div>;
}

export function CategoryCreator({onAdded,onCancel}:{onAdded:(id:string)=>void;onCancel:()=>void}) {
  const {settings,update} = useStudySettings();
  const [name,setName] = useState("");
  const [error,setError] = useState("");
  return <form className="fs-category-add" aria-label="新增修炼分类" onSubmit={e=>{
    e.preventDefault();const value=name.trim();
    if(!value){setError("请填写分类名称");return;}
    if(settings.categories.some(c=>c.name===value)){setError("这个分类已经存在；已删除的分类可在管理中恢复");return;}
    if(settings.categories.length>=200){setError("分类数量已达上限，请先整理分类");return;}
    const now=Date.now(),id=`cat_${now.toString(36)}_${Math.random().toString(36).slice(2,8)}`;
    update(s=>({...s,categories:[...s.categories,{id,name:value,aliases:[],archived:false,order:Math.max(-1,...s.categories.map(c=>c.order))+1,updatedAt:now}]}));
    onAdded(id);
  }}><div className="study-form-row">
    <input aria-label="新增分类名称" placeholder="例如：数学 / 阅读" maxLength={24} value={name} onChange={e=>setName(e.target.value)} autoFocus />
    <button type="submit" className="btn btn--primary">新增</button>
    <button type="button" className="btn" onClick={onCancel}>取消</button>
  </div>{error&&<p role="alert" className="study-help">{error}</p>}</form>;
}
export function DailyGoalEditor({ records }: { records: TrainRecord[] }) {
  const { settings, update } = useStudySettings();
  const [editing, setEditing] = useState(false),
    [kind, setKind] = useState(settings.dailyGoal.kind),
    [target, setTarget] = useState(String(settings.dailyGoal.target));
  const p = goalProgress(records, settings.dailyGoal);
  return (
    <section className="panel study-goal">
      <div className="panel__head">
        <h2 className="panel__title">今日修炼目标</h2>
        <button
          type="button"
          className="study-link"
          onClick={() => {
            setKind(settings.dailyGoal.kind);
            setTarget(String(settings.dailyGoal.target));
            setEditing((v) => !v);
          }}
        >
          调整目标
        </button>
      </div>
      <p className="study-goal__number">
        {Math.floor(p.value * 10) / 10}
        <small>
          {" "}
          / {p.target} {settings.dailyGoal.kind === "minutes" ? "分钟" : "轮"}
        </small>
      </p>
      <div className="quest__bar">
        <div
          className="quest__fill"
          style={{ width: `${Math.min(100, (p.value / p.target) * 100)}%` }}
        />
      </div>
      <p className="study-help">
        {p.done ? "今日目标已自动达成。" : "按自己的节奏修炼，进度自动记录。"} ·
        每天00:00更新
      </p>
      {editing && (
        <form
          className="study-form-row"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(target);
            if (
              !Number.isInteger(n) ||
              n < 1 ||
              n > (kind === "minutes" ? 1440 : 50)
            )
              return;
            update((s) => ({
              ...s,
              dailyGoal: { kind, target: n, updatedAt: Date.now() },
            }));
            setEditing(false);
          }}
        >
          <select
            aria-label="每日目标类型"
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
          >
            <option value="minutes">专注分钟</option>
            <option value="sessions">完整轮数</option>
          </select>
          <input
            aria-label="每日目标数值"
            type="number"
            min={1}
            max={kind === "minutes" ? 1440 : 50}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            required
          />
          <button className="btn btn--primary" type="submit">
            保存
          </button>
        </form>
      )}
    </section>
  );
}
function deadlineText(today: string, end: string): string {
  const days = calendarDaysBetween(today, end);
  if (!Number.isFinite(days)) return "";
  return days > 0 ? `距截止 ${days} 天` : days === 0 ? "今日截止" : "已到期";
}

export function StudyPlanCard({
  records, editable = false,
}: {
  records: readonly TrainRecord[];
  editable?: boolean;
}) {
  const { settings, update } = useStudySettings();
  const today = useDayKey();
  const plans = [settings.plan, ...(settings.agreements ?? [])].filter(
    (plan): plan is StudyPlan => Boolean(plan && !plan.removed),
  );
  const [editing, setEditing] = useState<StudyPlan | "new" | null>(null);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(shiftDate(today, 29));
  const [target, setTarget] = useState("45");
  const [kind, setKind] = useState<StudyPlan["kind"]>("minutes");
  const [error, setError] = useState("");

  const edit = (plan?: StudyPlan) => {
    setEditing(plan ?? "new");
    setTitle(plan?.title ?? "");
    setStart(plan?.startDate ?? today);
    setEnd(plan?.endDate ?? shiftDate(today, 29));
    setTarget(String(plan?.dailyTarget ?? settings.dailyGoal.target));
    setKind(plan?.kind ?? settings.dailyGoal.kind);
    setError("");
  };

  const store = (plan: StudyPlan) => update(current => {
    if (current.plan?.id === plan.id) {
      return { ...current, plan: plan.removed ? null : plan, planUpdatedAt: plan.updatedAt };
    }
    return {
      ...current,
      agreements: [...(current.agreements ?? []).filter(entry => entry.id !== plan.id), plan],
    };
  });

  return (
    <section className="panel study-plan">
      <div className="panel__head">
        <h2 className="panel__title">我的修炼之约</h2>
        {editable && <button className="study-link" type="button" onClick={() => edit()}>
          {plans.length ? "＋ 新增约定" : "立下约定"}
        </button>}
      </div>

      {plans.length === 0 && <p className="study-help">还没有修炼之约。</p>}
      {plans.map(plan => {
        const p = planProgress(records, plan, today);
        const unit = plan.kind === "minutes" ? "分钟" : "轮";
        return <article className="study-plan__entry" key={plan.id}>
          <div className="panel__head">
            <h3 className="study-plan__title">{plan.title}</h3>
            <span className="study-plan__deadline">{deadlineText(today, plan.endDate)}</span>
          </div>
          <p className="study-help">{plan.startDate} 至 {plan.endDate} · 每日 {plan.dailyTarget}{unit}</p>
          <div className="quest__bar"><div className="quest__fill"
            style={{ width: `${Math.min(100, (p.total / Math.max(1, p.target)) * 100)}%` }}
          /></div>
          <p className="study-help">
            累计 {Math.floor(p.total * 10) / 10} / {p.target}{unit} · 达标 {p.achievedDays} / {p.days} 天
            {p.done && " · 约定已完成"}
          </p>
          {editable && <div className="btn-row">
            <button className="study-link" type="button" onClick={() => edit(plan)}>调整约定</button>
            <button className="study-link" type="button" onClick={() => {
              if (window.confirm(`移除「${plan.title}」？`)) store({ ...plan, removed: true, updatedAt: Date.now() });
            }}>移除约定</button>
          </div>}
        </article>;
      })}

      {editing && (
        <form className="study-plan__form" onSubmit={e => {
          e.preventDefault();
          const n = Number(target);
          const days = calendarDaysBetween(start, end);
          if (!title.trim() || !Number.isInteger(n) || n < 1 ||
              n > (kind === "minutes" ? 1440 : 50) ||
              !Number.isInteger(days) || days < 0 || days > 3659) {
            setError("请填写有效名称、日期和每日目标。期限最长 10 年。");
            return;
          }
          store({
            id: editing === "new" ? randomId("agreement") : editing.id,
            title: title.trim(), startDate: start, endDate: end,
            kind, dailyTarget: n, updatedAt: Date.now(),
          });
          setEditing(null);
        }}>
          <label>
            约定名称
            <input aria-label="约定名称" value={title} maxLength={48}
              placeholder="例如：30 天完成一轮复习" onChange={e => setTitle(e.target.value)} required />
          </label>
          <div className="study-plan__dates">
            <label>
              开始日期
              <input aria-label="约定开始日期" type="date" value={start}
                onChange={e => setStart(e.target.value)} required />
            </label>
            <label>
              结束日期
              <input aria-label="约定结束日期" type="date" value={end} min={start}
                onChange={e => setEnd(e.target.value)} required />
            </label>
          </div>
          {end && <p className="study-plan__deadline">{deadlineText(today, end)}</p>}
          <div className="study-plan__target">
            <select aria-label="约定目标类型" value={kind} onChange={e => setKind(e.target.value as StudyPlan["kind"])}>
              <option value="minutes">每天专注分钟</option>
              <option value="sessions">每天完整轮数</option>
            </select>
            <input aria-label="约定每日目标" type="number" min={1} max={kind === "minutes" ? 1440 : 50}
              value={target} onChange={e => setTarget(e.target.value)} required />
          </div>
          {error && <p role="alert" className="study-help">{error}</p>}
          <div className="btn-row">
            <button className="btn btn--primary" type="submit">保存约定</button>
            <button className="btn" type="button" onClick={() => setEditing(null)}>取消</button>
          </div>
        </form>
      )}
    </section>
  );
}
