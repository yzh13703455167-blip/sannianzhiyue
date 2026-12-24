import { useEffect, useState } from "react";
import { localDateKey } from "../domain/records";
export function useDayKey() {
  const [day, setDay] = useState(localDateKey);
  useEffect(() => {
    const update = () => setDay(localDateKey());
    const timer = setInterval(update, 15000);
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return day;
}
