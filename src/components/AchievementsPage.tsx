import type { ReactNode } from "react";
import { studyAchievements } from "../domain/journey";
import type { TrainRecord } from "../domain/records";

export function AchievementsPage({ records, corner }: {
  records: readonly TrainRecord[];
  corner: ReactNode;
}) {
  const achievements = studyAchievements(records);
  const done = achievements.filter(achievement => achievement.done).length;
  return (
    <div className="page page--achievements">
      {corner}
      <header className="page-head">
        <h1 className="page-head__title">修炼成就</h1>
        <p className="page-head__sub">已达成 {done} / {achievements.length}</p>
      </header>
      <section className="panel">
        <ul className="study-achievements">
          {achievements.map(achievement => (
            <li key={achievement.id} className={achievement.done ? "is-done" : ""}>
              <b>{achievement.done && <span aria-hidden="true">✓ </span>}{achievement.title}</b>
              <span>{achievement.desc}</span>
              <small>{achievement.done ? "已达成" : `${Math.floor(achievement.progress)} / ${achievement.target}`}</small>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
