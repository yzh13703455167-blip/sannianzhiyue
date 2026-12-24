import { describe, expect, it, vi } from 'vitest';
import { LeaderboardApi, normalizeRows } from './leaderboard';
import { CloudError } from './supabase';

const CONFIG = { url: 'https://demo.supabase.co', anonKey: 'anon-key' };

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  ) as unknown as typeof fetch;
}

describe('榜单数据整理', () => {
  it('按名次排序，去掉没有昵称的脏数据', () => {
    const rows = normalizeRows([
      { rank: 3, nickname: '药老', exp: 10, realm: '斗尊', public_id: 'c' },
      { rank: 1, nickname: '萧炎', exp: 99, realm: '斗帝', public_id: 'a' },
      { rank: 2, nickname: '   ', exp: 5 },
      { rank: 2, nickname: '云韵', exp: 'bad', realm: null, public_id: 'b' },
    ]);
    expect(rows.map((r) => r.nickname)).toEqual(['萧炎', '云韵', '药老']);
    expect(rows[1]!.exp).toBe(0);
    expect(rows[1]!.realm).toBe('');
  });

  it('不是数组就返回空列表', () => {
    expect(normalizeRows(null)).toEqual([]);
    expect(normalizeRows({})).toEqual([]);
  });

  it('负数经验归零，名次缺失时按顺序补', () => {
    const rows = normalizeRows([{ nickname: '甲', exp: -5 }, { nickname: '乙', exp: 3 }]);
    expect(rows[0]!.rank).toBe(1);
    expect(rows[0]!.exp).toBe(0);
    expect(rows[1]!.rank).toBe(2);
  });
});

describe('提交成绩', () => {
  it('成功时带回名次与短 id', async () => {
    const api = new LeaderboardApi(CONFIG, fakeFetch(200, { status: 'ok', rank: 7, public_id: 'abc' }));
    await expect(
      api.submit({ accountId: 'a'.repeat(40), nickname: '萧炎', exp: 1234, realm: '斗帝' }),
    ).resolves.toEqual({ status: 'ok', rank: 7, publicId: 'abc' });
  });

  it('昵称被占用时如实返回', async () => {
    const api = new LeaderboardApi(CONFIG, fakeFetch(200, { status: 'nickname_taken' }));
    await expect(
      api.submit({ accountId: 'a'.repeat(40), nickname: '萧炎', exp: 0, realm: '' }),
    ).resolves.toEqual({ status: 'nickname_taken' });
  });

  it('昵称不合规时如实返回', async () => {
    const api = new LeaderboardApi(CONFIG, fakeFetch(200, { status: 'bad_nickname' }));
    await expect(
      api.submit({ accountId: 'a'.repeat(40), nickname: 'x', exp: 0, realm: '' }),
    ).resolves.toEqual({ status: 'bad_nickname' });
  });

  it('云端没建表时给出明确提示', async () => {
    const api = new LeaderboardApi(CONFIG, fakeFetch(404, { message: 'Could not find the function' }));
    await expect(api.top(50)).rejects.toBeInstanceOf(CloudError);
    await expect(api.top(50)).rejects.toMatchObject({ code: 'schema_missing' });
  });

  it('网络异常时抛 CloudError(network)', async () => {
    const failing = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    const api = new LeaderboardApi(CONFIG, failing);
    await expect(api.top(50)).rejects.toMatchObject({ code: 'network' });
  });
});

describe('拉取榜单', () => {
  it('请求打到 leaderboard_top，并整理返回值', async () => {
    const fetchImpl = fakeFetch(200, [{ rank: 1, nickname: '萧炎', exp: 100, realm: '斗帝', public_id: 'a' }]);
    const api = new LeaderboardApi(CONFIG, fetchImpl);
    const rows = await api.top(50);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.nickname).toBe('萧炎');
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(String(url)).toContain('/rest/v1/rpc/leaderboard_top');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ p_limit: 50 });
  });
});
