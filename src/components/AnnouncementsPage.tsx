import { useEffect, useState, type ReactNode } from "react";
import { IS_TEST } from "../config/variant";
import { MEMOIR_PUBLISHABLE_KEY } from "../data/memoirContent";

const PUBLIC_ANNOUNCEMENTS_URL = "/announcement-content?select=id,title,body,version,published_at&order=published_at.desc,id.desc&limit=30";
const publishDate = new Intl.DateTimeFormat("zh-CN", { dateStyle: "long" });

interface Announcement {
  id: number;
  title: string;
  body: string;
  version: string | null;
  published_at: string;
}

function isAnnouncement(row: unknown): row is Announcement {
  if (!row || typeof row !== "object") return false;
  const item = row as Partial<Announcement>;
  return typeof item.id === "number" &&
    typeof item.title === "string" &&
    typeof item.body === "string" &&
    (item.version === null || typeof item.version === "string") &&
    typeof item.published_at === "string" &&
    Number.isFinite(Date.parse(item.published_at));
}

type LoadState =
  | { phase: "loading" | "error" }
  | { phase: "ready"; items: Announcement[] };

export function AnnouncementsPage({ corner }: { corner: ReactNode }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState>({ phase: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    async function load() {
      if (!IS_TEST && !MEMOIR_PUBLISHABLE_KEY) {
        setState({phase: "ready", items: []});
        return;
      }
      setState({ phase: "loading" });
      try {
        const response = await fetch(IS_TEST ? "/api/announcements" : PUBLIC_ANNOUNCEMENTS_URL, {
          headers: IS_TEST ? undefined : { apikey: MEMOIR_PUBLISHABLE_KEY },
          cache: "no-store",
          credentials: "omit",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Announcement request failed");
        const rows: unknown = await response.json();
        if (!Array.isArray(rows) || !rows.every(isAnnouncement)) throw new Error("Invalid announcement list");
        if (active) setState({ phase: "ready", items: rows });
      } catch {
        if (active) setState({ phase: "error" });
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void load();
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  return (
    <div className="page page--announcements">
      {corner}
      <header className="page-head">
        <h1 className="page-head__title">公告</h1>
        <button type="button" className="study-link" disabled={state.phase === "loading"} onClick={() => setAttempt(n => n + 1)}>刷新</button>
      </header>
      {state.phase === "loading" && <p className="panel study-help" role="status">正在读取公告…</p>}
      {state.phase === "error" && <p className="panel study-help" role="status">暂时无法读取公告，可以刷新重试。</p>}
      {state.phase === "ready" && state.items.length === 0 && <p className="panel study-help">暂无公告</p>}
      {state.phase === "ready" && state.items.map(item => (
        <article className="panel announcement" key={item.id}>
          <h2 className="panel__title">{item.title}</h2>
          <div className="announcement__meta">
            {item.version && <span>版本 {item.version}</span>}
            <time dateTime={item.published_at}>{publishDate.format(new Date(item.published_at))}</time>
          </div>
          <p className="announcement__body">{item.body}</p>
        </article>
      ))}
    </div>
  );
}
