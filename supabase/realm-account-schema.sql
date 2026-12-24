create schema if not exists realm_private;
revoke all on schema realm_private from public, anon, authenticated;
-- Netlify Database: private server-only access, no public PostgREST.
-- ============================================================================
-- 修炼背词 · 云端存档（Supabase / PostgreSQL）
--
-- 用法：Supabase 控制台 → SQL Editor → New query → 全文粘贴 → Run。
-- 可以重复执行，不会清掉已有数据。
--
-- 设计要点：
--   1. 客户端上传的是 **AES-GCM 密文**，数据库里没有任何单词、经验、境界明文。
--   2. 表本身对 anon 完全不可见（开启 RLS 且不建 policy，并收回表权限）；
--      外部只能通过下面两个函数访问，而函数要求提供 160 bit 的 vault_id，
--      它由恢复密钥单向派生，猜不出来。
--   3. sync_push 用 revision 做乐观锁：只有「我看到的版本 == 当前版本」才允许写，
--      否则返回 conflict + 最新一行，让客户端合并后重试。多设备同时用不会互相覆盖。
-- ============================================================================

create table if not exists realm_private.vocab_saves (
  vault_id          text        primary key,
  app               text        not null default 'realm-vocab-trainer',
  revision          bigint      not null default 1,
  device            text,
  updated_at        timestamptz not null default now(),
  client_updated_at bigint      not null default 0,
  iv                text        not null,
  ciphertext        text        not null,
  encoding          text        not null default 'raw',
  key_check         text        not null,
  size_bytes        integer     not null default 0,
  constraint vocab_saves_ciphertext_size check (char_length(ciphertext) <= 8000000),
  constraint vocab_saves_key_check_len check (char_length(key_check) between 8 and 128)
);

comment on table realm_private.vocab_saves is
  '修炼背词云端存档：只存 AES-GCM 密文，明文永远不出设备';

alter table realm_private.vocab_saves enable row level security;

-- 表对外的直接读写一律关闭，只留下面两个函数


-- ---------------------------------------------------------------------------
-- 拉取：不存在时返回 null
-- ---------------------------------------------------------------------------
create or replace function realm_private.sync_pull(p_vault_id text)
returns jsonb
language sql
security invoker
set search_path = realm_private, pg_temp
as $$
  select to_jsonb(r)
  from (
    select vault_id, revision, device, updated_at, client_updated_at,
           iv, ciphertext, encoding, key_check, size_bytes
    from realm_private.vocab_saves
    where vault_id = p_vault_id
  ) r;
$$;

-- ---------------------------------------------------------------------------
-- 推送：base_revision 不匹配时返回 conflict（附最新一行），否则写入并 revision + 1
-- ---------------------------------------------------------------------------
create or replace function realm_private.sync_push(
  p_vault_id          text,
  p_app               text,
  p_key_check         text,
  p_iv                text,
  p_ciphertext        text,
  p_encoding          text,
  p_client_updated_at bigint,
  p_base_revision     bigint,
  p_device            text,
  p_size_bytes        integer
)
returns jsonb
language plpgsql
security invoker
set search_path = realm_private, pg_temp
as $$
declare
  cur      realm_private.vocab_saves%rowtype;
  inserted integer := 0;
begin
  -- 用 on conflict 而不是「先查再插」：两台设备同时第一次写入时不会撞唯一键报错，
  -- 后到的那个会走到下面的 revision 检查并拿到 conflict。
  insert into realm_private.vocab_saves (
    vault_id, app, revision, device, client_updated_at,
    iv, ciphertext, encoding, key_check, size_bytes
  ) values (
    p_vault_id, coalesce(p_app, 'realm-vocab-trainer'), 1, p_device,
    coalesce(p_client_updated_at, 0), p_iv, p_ciphertext,
    coalesce(p_encoding, 'raw'), p_key_check, coalesce(p_size_bytes, 0)
  )
  on conflict (vault_id) do nothing;

  get diagnostics inserted = row_count;

  select * into cur
  from realm_private.vocab_saves
  where vault_id = p_vault_id
  for update;

  if inserted = 1 then
    return jsonb_build_object('status', 'created', 'row', to_jsonb(cur));
  end if;

  if cur.key_check <> p_key_check then
    return jsonb_build_object('status', 'key_mismatch', 'row', to_jsonb(cur));
  end if;

  if p_base_revision <> cur.revision then
    return jsonb_build_object('status', 'conflict', 'row', to_jsonb(cur));
  end if;

  update realm_private.vocab_saves
  set revision          = cur.revision + 1,
      app               = coalesce(p_app, cur.app),
      device            = p_device,
      updated_at        = now(),
      client_updated_at = coalesce(p_client_updated_at, 0),
      iv                = p_iv,
      ciphertext        = p_ciphertext,
      encoding          = coalesce(p_encoding, 'raw'),
      key_check         = p_key_check,
      size_bytes        = coalesce(p_size_bytes, 0)
  where vault_id = p_vault_id
  returning * into cur;

  return jsonb_build_object('status', 'updated', 'row', to_jsonb(cur));
end;
$$;

-- ---------------------------------------------------------------------------
-- 权限：只暴露两个函数
-- ---------------------------------------------------------------------------






-- 让 PostgREST 立刻识别新函数（否则可能报 "Could not find the function"）


-- ---------------------------------------------------------------------------
-- 可选：方便你在控制台里看一眼「有几个存档、多大」，但看不到内容
-- ---------------------------------------------------------------------------
-- select vault_id, app, revision, device, updated_at, size_bytes from realm_private.vocab_saves;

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

create table if not exists realm_private.vocab_leaderboard (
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

comment on table realm_private.vocab_leaderboard is
  '排行榜：只存昵称、经验、境界；不存密钥、不存存档内容';

alter table realm_private.vocab_leaderboard enable row level security;


-- ---------------------------------------------------------------------------
-- 提交自己的成绩（同时占用昵称）。昵称被别的号占了就返回 nickname_taken。
-- ---------------------------------------------------------------------------
create or replace function realm_private.leaderboard_submit(
  p_account_id text,
  p_nickname   text,
  p_exp        bigint,
  p_realm      text
)
returns jsonb
language plpgsql
security invoker
set search_path = realm_private, pg_temp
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
  from realm_private.vocab_leaderboard
  where nickname_key = v_key
  for update;

  if v_owner is not null and v_owner <> p_account_id then
    return jsonb_build_object('status', 'nickname_taken');
  end if;

  insert into realm_private.vocab_leaderboard (account_id, nickname, nickname_key, exp, realm)
  values (p_account_id, v_nick, v_key, greatest(coalesce(p_exp, 0), 0), coalesce(p_realm, ''))
  on conflict (account_id) do update
    set nickname     = excluded.nickname,
        nickname_key = excluded.nickname_key,
        exp          = excluded.exp,
        realm        = excluded.realm,
        updated_at   = now();

  select count(*) + 1 into v_rank
  from realm_private.vocab_leaderboard
  where exp > (select exp from realm_private.vocab_leaderboard where account_id = p_account_id);

  return jsonb_build_object(
    'status', 'ok',
    'rank', v_rank,
    'public_id', (select public_id from realm_private.vocab_leaderboard where account_id = p_account_id)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 取排行榜前 N 名（默认 50）。只返回昵称/经验/境界/短 id。
-- ---------------------------------------------------------------------------
create or replace function realm_private.leaderboard_top(p_limit integer default 50)
returns jsonb
language sql
security invoker
set search_path = realm_private, pg_temp
as $$
  select coalesce(jsonb_agg(row_to_json(t) order by t.rank), '[]'::jsonb)
  from (
    select
      row_number() over (order by exp desc, updated_at asc) as rank,
      nickname,
      exp,
      realm,
      public_id
    from realm_private.vocab_leaderboard
    order by exp desc, updated_at asc
    limit greatest(1, least(coalesce(p_limit, 50), 200))
  ) t;
$$;

-- ---------------------------------------------------------------------------
-- 权限：只暴露两个函数
-- ---------------------------------------------------------------------------







-- ---------------------------------------------------------------------------
-- 可选：在控制台看一眼榜单
-- ---------------------------------------------------------------------------
-- select public_id, nickname, exp, realm, updated_at from realm_private.vocab_leaderboard order by exp desc limit 20;

-- 修炼之约：三榜、真实好友与每周共同目标。
-- 先执行 leaderboard.sql，再执行本文件；可重复执行，不删除已有记录。
-- 账号凭证沿用云存档的私有 vaultId。公开好友码不具备账号权限。

alter table realm_private.vocab_leaderboard add column if not exists week_start date;
alter table realm_private.vocab_leaderboard add column if not exists week_seconds bigint not null default 0;
alter table realm_private.vocab_leaderboard add column if not exists previous_seconds bigint not null default 0;
create unique index if not exists lb_public_id_unique on realm_private.vocab_leaderboard(public_id);
create table if not exists realm_private.study_friendships (
 sender text not null references realm_private.vocab_leaderboard(account_id) on delete cascade,
 recipient text not null references realm_private.vocab_leaderboard(account_id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','accepted')),
 weekly_target_minutes integer not null default 300 check(weekly_target_minutes between 30 and 6000),
 created_at timestamptz not null default now(),
 primary key(sender,recipient), check(sender<>recipient)
);
create unique index if not exists study_friend_pair_unique on realm_private.study_friendships(least(sender,recipient),greatest(sender,recipient));
alter table realm_private.study_friendships enable row level security;


create or replace function realm_private.study_week_start() returns date language sql stable set search_path=realm_private,pg_temp as $$
 select date_trunc('week',now() at time zone 'Asia/Shanghai')::date;
$$;
create or replace function realm_private.study_week_seconds(p_week date,p_current bigint,p_previous bigint,p_offset integer default 0) returns bigint language sql stable set search_path=realm_private,pg_temp as $$
 select case when p_week=realm_private.study_week_start()-p_offset*7 then p_current
 when p_offset=1 and p_week=realm_private.study_week_start() then p_previous else 0 end;
$$;
create or replace function realm_private.study_submit(p_account_id text,p_nickname text,p_exp bigint,p_realm text,p_week_start date,p_week_seconds bigint,p_previous_seconds bigint)
returns jsonb language plpgsql security invoker set search_path=realm_private,pg_temp as $$
declare result jsonb;
begin
 if p_account_id is null or p_account_id !~ '^([a-f0-9]{40}|[a-f0-9]{64})$' then return jsonb_build_object('status','bad_account'); end if;
 result:=realm_private.leaderboard_submit(p_account_id,p_nickname,p_exp,p_realm);
 if result->>'status'='ok' then
  update realm_private.vocab_leaderboard set week_start=p_week_start,
   week_seconds=greatest(0,least(coalesce(p_week_seconds,0),604800)),
   previous_seconds=greatest(0,least(coalesce(p_previous_seconds,0),604800))
   where account_id=p_account_id;
 end if;
 return result;
exception when unique_violation then return jsonb_build_object('status','nickname_taken');
end; $$;

create or replace function realm_private.study_board(p_account_id text,p_scope text default 'all',p_metric text default 'exp',p_limit integer default 200)
returns jsonb language sql security invoker set search_path=realm_private,pg_temp as $$
 with me as(select * from realm_private.vocab_leaderboard where account_id=p_account_id),
 eligible as(
 select l.*,realm_private.study_week_seconds(l.week_start,l.week_seconds,l.previous_seconds) as weekly,
 realm_private.study_week_seconds(l.week_start,l.week_seconds,l.previous_seconds,1) as previous
 from realm_private.vocab_leaderboard l where
 p_scope='all' or (p_scope='realm' and split_part(l.realm,' · ',1)=(select split_part(realm,' · ',1) from me)) or
 (p_scope='friends' and (l.account_id=p_account_id or exists(select 1 from realm_private.study_friendships f where f.status='accepted' and ((f.sender=p_account_id and f.recipient=l.account_id) or(f.recipient=p_account_id and f.sender=l.account_id)))))
 ), ranked as(
 select row_number() over(order by (case when p_metric='week' then weekly else exp end) desc,public_id asc) as rank,
 nickname,exp,realm,public_id,weekly as week_seconds,previous as previous_seconds,account_id
 from eligible
 )
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(t)-'account_id' order by rank) from(select * from ranked order by rank limit greatest(1,least(coalesce(p_limit,200),200)))t),'[]'::jsonb),
 'my_rank',(select rank from ranked where account_id=p_account_id));
$$;

create or replace function realm_private.study_friends(p_account_id text)
returns jsonb language sql security invoker set search_path=realm_private,pg_temp as $$
 select coalesce(jsonb_agg(jsonb_build_object('public_id',l.public_id,'nickname',l.nickname,'realm',l.realm,
 'status',f.status,'incoming',f.recipient=p_account_id,'weekly_target_minutes',f.weekly_target_minutes,
 'week_seconds',realm_private.study_week_seconds(l.week_start,l.week_seconds,l.previous_seconds),
 'previous_seconds',realm_private.study_week_seconds(l.week_start,l.week_seconds,l.previous_seconds,1)) order by l.nickname),'[]'::jsonb)
 from realm_private.study_friendships f join realm_private.vocab_leaderboard l on l.account_id=case when f.sender=p_account_id then f.recipient else f.sender end
 where f.sender=p_account_id or f.recipient=p_account_id;
$$;

create or replace function realm_private.study_friend_action(p_account_id text,p_public_id text,p_action text,p_target integer default 300)
returns jsonb language plpgsql security invoker set search_path=realm_private,pg_temp as $$
declare other_id text; relation realm_private.study_friendships%rowtype; pair_key text;
begin
 if not exists(select 1 from realm_private.vocab_leaderboard where account_id=p_account_id) then return jsonb_build_object('status','bad_account'); end if;
 select account_id into other_id from realm_private.vocab_leaderboard where public_id=lower(btrim(p_public_id));
 if other_id is null then return jsonb_build_object('status','not_found'); end if;
 if other_id=p_account_id then return jsonb_build_object('status','self'); end if;
 pair_key:=least(p_account_id,other_id)||greatest(p_account_id,other_id);
 perform pg_advisory_xact_lock(hashtextextended(pair_key,0));
 select * into relation from realm_private.study_friendships where (sender=p_account_id and recipient=other_id)or(sender=other_id and recipient=p_account_id) for update;
 if p_action='request' then
  if relation.sender is not null then return jsonb_build_object('status',case when relation.status='accepted' then 'already_friends' else 'pending' end); end if;
  insert into realm_private.study_friendships(sender,recipient) values(p_account_id,other_id);
 elsif p_action='accept' then
  if relation.recipient<>p_account_id or relation.status<>'pending' or relation.sender is null then return jsonb_build_object('status','not_allowed'); end if;
  update realm_private.study_friendships set status='accepted' where sender=relation.sender and recipient=relation.recipient;
 elsif p_action='remove' then
  delete from realm_private.study_friendships where(sender=p_account_id and recipient=other_id)or(sender=other_id and recipient=p_account_id);
 elsif p_action='goal' then
  if relation.status is distinct from 'accepted' or p_target is null or p_target<30 or p_target>6000 then return jsonb_build_object('status','not_allowed'); end if;
  update realm_private.study_friendships set weekly_target_minutes=p_target where sender=relation.sender and recipient=relation.recipient;
 else return jsonb_build_object('status','not_allowed');
 end if;
 return jsonb_build_object('status','ok');
end; $$;














create table if not exists realm_private.realm_accounts (
 id uuid primary key,
 app text not null check(app in ('realm-vocab-trainer','realm-vocab-trainer-test')),
 username text not null,
 username_key text not null,
 password_hash text not null,
 vault_id text not null unique check(vault_id ~ '^[a-f0-9]{40}$'),
 key_check text not null check(key_check ~ '^[a-f0-9]{40}$'),
 vault_envelope jsonb not null,
 created_at timestamptz not null default now(),
 unique(app,username_key)
);
create table if not exists realm_private.realm_sessions (
 token_hash text primary key,
 user_id uuid not null references realm_private.realm_accounts(id) on delete cascade,
 expires_at timestamptz not null,
 created_at timestamptz not null default now()
);
create index if not exists realm_sessions_user on realm_private.realm_sessions(user_id);
create index if not exists realm_sessions_expiry on realm_private.realm_sessions(expires_at);
create table if not exists realm_private.realm_auth_limits (
 bucket text primary key,
 hits integer not null default 1,
 expires_at timestamptz not null
);
alter table realm_private.realm_accounts enable row level security;
alter table realm_private.realm_sessions enable row level security;
alter table realm_private.realm_auth_limits enable row level security;
revoke all on realm_private.realm_accounts, realm_private.realm_sessions, realm_private.realm_auth_limits from public;

-- Existing accounts remain valid; their owners can bind a phone after password login.
alter table realm_private.realm_accounts add column if not exists phone text;
alter table realm_private.realm_accounts add column if not exists recovery_hash text;
create unique index if not exists realm_accounts_phone_unique on realm_private.realm_accounts(app,phone) where phone is not null;

revoke all on all tables in schema realm_private from public, anon, authenticated;
revoke all on all sequences in schema realm_private from public, anon, authenticated;
revoke all on all functions in schema realm_private from public, anon, authenticated;

alter table realm_private.vocab_leaderboard enable row level security;
alter table realm_private.study_friendships enable row level security;
