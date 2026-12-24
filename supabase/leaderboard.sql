-- ============================================================================
-- 修炼背词 · 排行榜（Supabase / PostgreSQL）
--
-- 用法：Supabase 控制台 → SQL Editor → New query → 全文粘贴 → Run。
-- 可以重复执行，不会清掉已有数据。
--
-- 身份约定（与云端存档共用一套）：
--   账号 id = vault_id，由恢复密钥单向派生（SHA-256），知道它等于知道恢复密钥。
--   所以「一个号 = 一份恢复密钥 = 一个人」，昵称在全服唯一，别人抢不走。
--
-- 隐私：排行榜只公开 昵称 / 经验 / 境界 / 排名，不公开恢复密钥、不公开存档内容。
-- ============================================================================

create table if not exists public.vocab_leaderboard (
  account_id   text        primary key,
  -- 对外的短 id：只用于「哪一行是我」，反推不出 account_id
  public_id    text        generated always as (left(md5(account_id), 10)) stored,
  nickname     text        not null,
  -- 昵称归一化后的唯一键，防止两个人用同一个名字
  nickname_key text        not null unique,
  exp          bigint      not null default 0,
  realm        text        not null default '',
  updated_at   timestamptz not null default now(),
  constraint lb_nickname_len   check (char_length(nickname) between 2 and 12),
  constraint lb_nickname_clean check (nickname !~ '\s'),
  constraint lb_exp_range      check (exp >= 0 and exp <= 100000000),
  constraint lb_realm_len      check (char_length(realm) <= 40)
);

comment on table public.vocab_leaderboard is
  '排行榜：只存昵称、经验、境界；不存密钥、不存存档内容';

alter table public.vocab_leaderboard enable row level security;
revoke all on table public.vocab_leaderboard from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 提交自己的成绩（同时占用昵称）。昵称被别的号占了就返回 nickname_taken。
-- ---------------------------------------------------------------------------
create or replace function public.leaderboard_submit(
  p_account_id text,
  p_nickname   text,
  p_exp        bigint,
  p_realm      text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_nick  text := btrim(p_nickname);
  v_key   text := lower(btrim(p_nickname));
  v_owner text;
  v_rank  bigint;
begin
  if char_length(p_account_id) < 16 then
    return jsonb_build_object('status', 'bad_account');
  end if;
  if char_length(v_nick) < 2 or char_length(v_nick) > 12 or v_nick ~ '\s' then
    return jsonb_build_object('status', 'bad_nickname');
  end if;

  select account_id into v_owner
  from public.vocab_leaderboard
  where nickname_key = v_key
  for update;

  if v_owner is not null and v_owner <> p_account_id then
    return jsonb_build_object('status', 'nickname_taken');
  end if;

  insert into public.vocab_leaderboard (account_id, nickname, nickname_key, exp, realm)
  values (p_account_id, v_nick, v_key, greatest(coalesce(p_exp, 0), 0), coalesce(p_realm, ''))
  on conflict (account_id) do update
    set nickname     = excluded.nickname,
        nickname_key = excluded.nickname_key,
        exp          = excluded.exp,
        realm        = excluded.realm,
        updated_at   = now();

  select count(*) + 1 into v_rank
  from public.vocab_leaderboard
  where exp > (select exp from public.vocab_leaderboard where account_id = p_account_id);

  return jsonb_build_object(
    'status', 'ok',
    'rank', v_rank,
    'public_id', (select public_id from public.vocab_leaderboard where account_id = p_account_id)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 取排行榜前 N 名（默认 50）。只返回昵称/经验/境界/短 id。
-- ---------------------------------------------------------------------------
create or replace function public.leaderboard_top(p_limit integer default 50)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t.rank), '[]'::jsonb)
  from (
    select
      row_number() over (order by exp desc, updated_at asc) as rank,
      nickname,
      exp,
      realm,
      public_id
    from public.vocab_leaderboard
    order by exp desc, updated_at asc
    limit greatest(1, least(coalesce(p_limit, 50), 200))
  ) t;
$$;

-- ---------------------------------------------------------------------------
-- 权限：只暴露两个函数
-- ---------------------------------------------------------------------------
revoke all on function public.leaderboard_submit(text, text, bigint, text) from public;
revoke all on function public.leaderboard_top(integer) from public;
grant execute on function public.leaderboard_submit(text, text, bigint, text) to anon, authenticated;
grant execute on function public.leaderboard_top(integer) to anon, authenticated;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- 可选：在控制台看一眼榜单
-- ---------------------------------------------------------------------------
-- select public_id, nickname, exp, realm, updated_at from public.vocab_leaderboard order by exp desc limit 20;
