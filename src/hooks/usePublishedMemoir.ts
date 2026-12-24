import {useEffect, useState} from 'react';
import {IS_TEST} from '../config/variant';
import {MEMOIR_PUBLISHABLE_KEY, parseMemoirContent, type MemoirContent} from '../data/memoirContent';

type MemoirResult = {status: 'ready'; content: MemoirContent | null} | {status: 'failed'; content: null};
const failed: MemoirResult = {status:'failed',content:null};
const pending = new Map<string, Promise<MemoirResult>>();
const MEMOIR_TIMEOUT_MS = 8_000;

function fetchMemoir(id: string) {
  if (!MEMOIR_PUBLISHABLE_KEY && !IS_TEST) {
    return Promise.resolve<MemoirResult>({status:'ready', content:null});
  }
  const existing = pending.get(id);
  if (existing) return existing;
  const url = IS_TEST
    ? '/api/memoir/'+encodeURIComponent(id)
    : `/memoir-content?select=content&realm_id=eq.${encodeURIComponent(id)}&limit=1`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MEMOIR_TIMEOUT_MS);
  const request = fetch(url, {
    signal:controller.signal,
    cache:'no-store',
    credentials:'omit',
    headers:IS_TEST ? undefined : {apikey:MEMOIR_PUBLISHABLE_KEY},
  }).then(async (response): Promise<MemoirResult> => {
    if (!response.ok) return failed;
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) return failed;
    if (rows.length === 0) return {status:'ready',content:null};
    const content = parseMemoirContent(rows[0]?.content);
    return content ? {status:'ready',content} : failed;
  }).catch(() => failed).finally(() => {
    clearTimeout(timeout);
    pending.delete(id);
  });
  pending.set(id, request);
  return request;
}

export function usePublishedMemoir(id: string | null) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{id: string; attempt: number; value: MemoirResult} | null>(null);
  useEffect(() => {
    if (!id) { setResult(null); return; }
    let active = true;
    void fetchMemoir(id).then(value => {
      if (active) setResult({id,attempt,value});
    });
    return () => { active = false; };
  }, [id,attempt]);
  const current = result?.id === id && result.attempt === attempt ? result.value : null;
  return {
    content:current?.content ?? null,
    status:current?.status ?? (id ? 'loading' : 'ready'),
    retry:() => setAttempt(previous => previous + 1),
  };
}
