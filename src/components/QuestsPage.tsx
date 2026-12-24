import type { ReactNode } from "react";
import type { TrainRecord } from "../domain/records";
import { DailyPlanList } from "./DailyPlanList";
import { DailyGoalEditor, StudyPlanCard } from "./StudyPreferences";

export function QuestsPage({ corner, records, onStartPlan }: {
  corner: ReactNode;
  records: TrainRecord[];
  onStartPlan: (id: string) => void;
}) {
  return (
    <div className="page page--quests">
      {corner}
      <header className="page-head">
        <h1 className="page-head__title">修炼之约</h1>
      </header>
      <DailyPlanList records={records} onStartPlan={onStartPlan} editable />
      <StudyPlanCard records={records} editable />
      <DailyGoalEditor records={records} />
    </div>
  );
}
