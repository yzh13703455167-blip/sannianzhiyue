import {
  focusSecondsOf,
  isTestRecord,
  entryGroup,
  entryMeta,
  localDateKey,
  type TrainRecord,
} from "../domain/records";

interface Props {
  records: TrainRecord[];
  /** 开始一次番茄钟（主路径） */
  onStartFocus?: () => void;
}

const GROUPS: Array<{ id: "english" | "body" | "custom"; label: string }> = [
  { id: "english", label: "学习" },
  { id: "body", label: "体修" },
  { id: "custom", label: "自定义" },
];

function timeOf(timestamp: number): string {
  const d = new Date(timestamp);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * 修炼记录：今天记下的每一条都在这里。
 * 按「学习 / 体修」分组，组内按时间排成一条轴；点任意一条可以改组数。
 */
export function RecordsBoard({ records, onStartFocus }: Props) {
  const today = localDateKey();
  const items = records
    .filter((r) => !isTestRecord(r) && r.date === today)
    .sort((a, b) => a.timestamp - b.timestamp);
  const totalExp = items.reduce((sum, r) => sum + r.exp, 0);

  return (
    <section className="records" aria-label="修炼记录">
      <header className="records__head">
        <h2 className="records__title">修炼记录</h2>
        <span className="records__meta">
          {items.length} 项 · {totalExp.toLocaleString("en-US")} EXP
        </span>
      </header>

      {onStartFocus && (
        <button type="button" className="focus-start" onClick={onStartFocus}>
          <span className="focus-start__main">开始修炼</span>
          <span className="focus-start__sub">
            选类别 · 5–180 分钟 · 结束自动结算
          </span>
        </button>
      )}

      {items.length === 0 && (
        <div className="records__empty">
          <span>今天还没有修炼记录</span>
        </div>
      )}

      {GROUPS.map((group) => {
        const list = items.filter((r) => entryGroup(r) === group.id);
        if (list.length === 0) return null;
        const sum = list.reduce((n, r) => n + r.exp, 0);
        return (
          <div className="rec-group" key={group.id}>
            <div className="rec-group__head">
              <span className="rec-group__name">{group.label}</span>
              <span className="rec-group__sum">
                +{sum.toLocaleString("en-US")}
              </span>
            </div>
            <div className="rec-timeline">
              {list.map((record) => {
                const meta = entryMeta(record);
                return (
                  <div
                    className="rec-row"
                    key={record.id}
                    data-record-id={record.id}
                  >
                    <span className="rec-row__time">
                      {timeOf(record.timestamp)}
                    </span>
                    <i className="rec-row__dot" aria-hidden="true" />
                    <span className="rec-row__main">
                      <b>{meta.label}</b>
                      <small>
                        {focusSecondsOf(record) > 0
                          ? `${Math.floor(focusSecondsOf(record) / 60)}分${Math.floor(focusSecondsOf(record) % 60)}秒 · ${record.focusCompleted === false ? "中途收功" : "完整修炼"}`
                          : `${meta.count} ${meta.unit} · ${meta.caption}`}
                      </small>
                    </span>
                    <span className="rec-row__exp">
                      +{record.exp.toLocaleString("en-US")}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}
