import { useCallback, useEffect, useState } from "react";
import {
  loadStudySettings,
  normalizeStudySettings,
  saveStudySettings,
  STUDY_SETTINGS_EVENT,
  STUDY_SETTINGS_KEY,
  type StudySettings,
} from "../domain/studySettings";
export function useStudySettings() {
  const [settings, setSettings] = useState(loadStudySettings);
  useEffect(() => {
    const read = () => setSettings(loadStudySettings());
    const storage = (e: StorageEvent) => {
      if (e.key === STUDY_SETTINGS_KEY) read();
    };
    window.addEventListener(STUDY_SETTINGS_EVENT, read);
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener(STUDY_SETTINGS_EVENT, read);
      window.removeEventListener("storage", storage);
    };
  }, []);
  const update = useCallback((change: (s: StudySettings) => StudySettings) => {
    const next = normalizeStudySettings(change(loadStudySettings()));
    saveStudySettings(next);
    setSettings(next);
  }, []);
  return { settings, update };
}
