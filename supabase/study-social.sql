-- 修炼之约：三榜、真实好友与每周共同目标。
-- 先执行 leaderboard.sql，再执行本文件；可重复执行，不删除已有记录。
-- 账号凭证沿用云存档的私有 vaultId。公开好友码不具备账号权限。
begin;
alter table public.vocab_leaderboard add column if not exists week_start date;
alter table public.vocab_leaderboard add column if not exists week_seconds bigint not null default 0;
alter table public.vocab_leaderboard add column if not exists previous_seconds bigint not null default 0;
create unique index if not exists lb_public_id_unique on public.vocab_leaderboard(public_id);
create table if not exists public.study_friendships (
 sender text not null references public.vocab_leaderboard(account_id) on delete cascade,
 recipient text not null references public.vocab_leaderboard(account_id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','accepted')),
 weekly_target_minutes integer not null default 300 check(weekly_target_minutes between 30 and 6000),
 created_at timestamptz not null default now(),
 primary key(sender,recipient), check(sender<>recipient)
);
create unique index if not exists study_friend_pair_unique on public.study_friendships(least(sender,recipient),greatest(sender,recipient));
alter table public.study_friendships enable row level security;
revoke all on public.study_friendships from anon,authenticated;

create or replace function public.study_week_start() returns date language sql stable set search_path=public,pg_temp as $$
 select date_trunc('week',now() at time zone 'Asia/Shanghai')::date;
$$;
create or replace function public.study_week_seconds(p_week date,p_current bigint,p_previous bigint,p_offset integer default 0) returns bigint language sql stable set search_path=public,pg_temp as $$
 select case when p_week=public.study_week_start()-p_offset*7 then p_current
 when p_offset=1 and p_week=public.study_week_start() then p_previous else 0 end;
$$;
create or replace function public.study_submit(p_account_id text,p_nickname text,p_exp bigint,p_realm text,p_week_start date,p_week_seconds bigint,p_previous_seconds bigint)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if p_account_id is null or p_account_id !~ '^([a-f0-9]{40}|[a-f0-9]{64})$' then return jsonb_build_object('status','bad_account'); end if;
 result:=public.leaderboard_submit(p_account_id,p_nickname,p_exp,p_realm);
 if result->>'status'='ok' then
  update public.vocab_leaderboard set week_start=p_week_start,
   week_seconds=greatest(0,least(coalesce(p_week_seconds,0),604800)),
   previous_seconds=greatest(0,least(coalesce(p_previous_seconds,0),604800))
   where account_id=p_account_id;
 end if;
 return result;
exception when unique_violation then return jsonb_build_object('status','nickname_taken');
end; $$;

create or replace function public.study_board(p_account_id text,p_scope text default 'all',p_metric text default 'exp',p_limit integer default 200)
returns jsonb language sql security definer set search_path=public,pg_temp as $$
 with me as(select * from public.vocab_leaderboard where account_id=p_account_id),
 eligible as(
 select l.*,public.study_week_seconds(l.week_start,l.week_seconds,l.previous_seconds) as weekly,
 public.study_week_seconds(l.week_start,l.week_seconds,l.previous_seconds,1) as previous
 from public.vocab_leaderboard l where
 p_scope='all' or (p_scope='realm' and split_part(l.realm,' · ',1)=(select split_part(realm,' · ',1) from me)) or
 (p_scope='friends' and (l.account_id=p_account_id or exists(select 1 from public.study_friendships f where f.status='accepted' and ((f.sender=p_account_id and f.recipient=l.account_id) or(f.recipient=p_account_id and f.sender=l.account_id)))))
 ), ranked as(
 select row_number() over(order by (case when p_metric='week' then weekly else exp end) desc,public_id asc) as rank,
 nickname,exp,realm,public_id,weekly as week_seconds,previous as previous_seconds,account_id
 from eligible
 )
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(t)-'account_id' order by rank) from(select * from ranked order by rank limit greatest(1,least(coalesce(p_limit,200),200)))t),'[]'::jsonb),
 'my_rank',(select rank from ranked where account_id=p_account_id));
$$;

create or replace function public.study_friends(p_account_id text)
returns jsonb language sql security definer set search_path=public,pg_temp as $$
 select coalesce(jsonb_agg(jsonb_build_object('public_id',l.public_id,'nickname',l.nickname,'realm',l.realm,
 'status',f.status,'incoming',f.recipient=p_account_id,'weekly_target_minutes',f.weekly_target_minutes,
 'week_seconds',public.study_week_seconds(l.week_start,l.week_seconds,l.previous_seconds),
 'previous_seconds',public.study_week_seconds(l.week_start,l.week_seconds,l.previous_seconds,1)) order by l.nickname),'[]'::jsonb)
 from public.study_friendships f join public.vocab_leaderboard l on l.account_id=case when f.sender=p_account_id then f.recipient else f.sender end
 where f.sender=p_account_id or f.recipient=p_account_id;
$$;

create or replace function public.study_friend_action(p_account_id text,p_public_id text,p_action text,p_target integer default 300)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare other_id text; relation public.study_friendships%rowtype; pair_key text;
begin
 if not exists(select 1 from public.vocab_leaderboard where account_id=p_account_id) then return jsonb_build_object('status','bad_account'); end if;
 select account_id into other_id from public.vocab_leaderboard where public_id=lower(btrim(p_public_id));
 if other_id is null then return jsonb_build_object('status','not_found'); end if;
 if other_id=p_account_id then return jsonb_build_object('status','self'); end if;
 pair_key:=least(p_account_id,other_id)||greatest(p_account_id,other_id);
 perform pg_advisory_xact_lock(hashtextextended(pair_key,0));
 select * into relation from public.study_friendships where (sender=p_account_id and recipient=other_id)or(sender=other_id and recipient=p_account_id) for update;
 if p_action='request' then
  if relation.sender is not null then return jsonb_build_object('status',case when relation.status='accepted' then 'already_friends' else 'pending' end); end if;
  insert into public.study_friendships(sender,recipient) values(p_account_id,other_id);
 elsif p_action='accept' then
  if relation.recipient<>p_account_id or relation.status<>'pending' or relation.sender is null then return jsonb_build_object('status','not_allowed'); end if;
  update public.study_friendships set status='accepted' where sender=relation.sender and recipient=relation.recipient;
 elsif p_action='remove' then
  delete from public.study_friendships where(sender=p_account_id and recipient=other_id)or(sender=other_id and recipient=p_account_id);
 elsif p_action='goal' then
  if relation.status is distinct from 'accepted' or p_target is null or p_target<30 or p_target>6000 then return jsonb_build_object('status','not_allowed'); end if;
  update public.study_friendships set weekly_target_minutes=p_target where sender=relation.sender and recipient=relation.recipient;
 else return jsonb_build_object('status','not_allowed');
 end if;
 return jsonb_build_object('status','ok');
end; $$;
revoke all on function public.study_week_start() from public;
revoke all on function public.study_week_seconds(date,bigint,bigint,integer) from public;
revoke all on function public.study_submit(text,text,bigint,text,date,bigint,bigint) from public;
revoke all on function public.study_board(text,text,text,integer) from public;
revoke all on function public.study_friends(text) from public;
revoke all on function public.study_friend_action(text,text,text,integer) from public;
grant execute on function public.study_submit(text,text,bigint,text,date,bigint,bigint) to anon,authenticated;
grant execute on function public.study_board(text,text,text,integer) to anon,authenticated;
grant execute on function public.study_friends(text) to anon,authenticated;
grant execute on function public.study_friend_action(text,text,text,integer) to anon,authenticated;
commit;
notify pgrst,'reload schema';
