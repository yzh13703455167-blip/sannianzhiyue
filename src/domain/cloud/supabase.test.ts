import { describe, expect, it } from 'vitest';
import { checkAnonKey, normalizeServerUrl } from './supabase';

function jwt(role: string): string {
  const payload = btoa(JSON.stringify({ role })).replace(/=+$/, '');
  return `header.${payload}.signature`;
}

describe('normalizeServerUrl', () => {
  it('接受项目根地址', () => {
    const out = normalizeServerUrl('https://abcdefghijklmnopqrst.supabase.co');
    expect(out).toEqual({ ok: true, url: 'https://abcdefghijklmnopqrst.supabase.co' });
  });

  it('自动去掉结尾的 /rest/v1（控制台常复制成这样）', () => {
    const out = normalizeServerUrl('https://abcdefghijklmnopqrst.supabase.co/rest/v1/');
    expect(out).toEqual({ ok: true, url: 'https://abcdefghijklmnopqrst.supabase.co' });
  });

  it('也接受 /rest 与斜杠结尾', () => {
    expect(normalizeServerUrl('https://x.supabase.co/rest/')).toEqual({
      ok: true,
      url: 'https://x.supabase.co',
    });
    expect(normalizeServerUrl('https://x.supabase.co/')).toEqual({
      ok: true,
      url: 'https://x.supabase.co',
    });
  });

  it('拒绝空、非 http(s)、带参数与公网 http', () => {
    expect(normalizeServerUrl('').ok).toBe(false);
    expect(normalizeServerUrl('ftp://x.supabase.co').ok).toBe(false);
    expect(normalizeServerUrl('https://x.supabase.co?apikey=1').ok).toBe(false);
    expect(normalizeServerUrl('http://x.supabase.co').ok).toBe(false);
  });

  it('本机 http 调试放行', () => {
    expect(normalizeServerUrl('http://127.0.0.1:4789').ok).toBe(true);
    expect(normalizeServerUrl('http://localhost:4789').ok).toBe(true);
  });
});

describe('checkAnonKey', () => {
  it('接受新版 publishable key', () => {
    const key = `sb_publishable_${'a'.repeat(40)}`;
    expect(checkAnonKey(key)).toEqual({ ok: true, key });
  });

  it('接受旧版 anon JWT', () => {
    const key = jwt('anon');
    expect(checkAnonKey(key)).toEqual({ ok: true, key });
  });

  it('拒绝 secret / service_role', () => {
    expect(checkAnonKey(`sb_secret_${'a'.repeat(40)}`).ok).toBe(false);
    expect(checkAnonKey(jwt('service_role')).ok).toBe(false);
    expect(checkAnonKey('service_role').ok).toBe(false);
  });

  it('拒绝空与过短', () => {
    expect(checkAnonKey('').ok).toBe(false);
    expect(checkAnonKey('short').ok).toBe(false);
  });
});
