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

create table if not exists public.vocab_saves (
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

comment on table public.vocab_saves is
  '修炼背词云端存档：只存 AES-GCM 密文，明文永远不出设备';

alter table public.vocab_saves enable row level security;

-- 表对外的直接读写一律关闭，只留下面两个函数
revoke all on table public.vocab_saves from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 拉取：不存在时返回 null
-- ---------------------------------------------------------------------------
create or replace function public.sync_pull(p_vault_id text)
returns jsonb
language sql
security definer
set search_path = public, pg_temp
as $$
  select to_jsonb(r)
  from (
    select vault_id, revision, device, updated_at, client_updated_at,
           iv, ciphertext, encoding, key_check, size_bytes
    from public.vocab_saves
    where vault_id = p_vault_id
  ) r;
$$;

-- ---------------------------------------------------------------------------
-- 推送：base_revision 不匹配时返回 conflict（附最新一行），否则写入并 revision + 1
-- ---------------------------------------------------------------------------
create or replace function public.sync_push(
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
security definer
set search_path = public, pg_temp
as $$
declare
  cur      public.vocab_saves%rowtype;
  inserted integer := 0;
begin
  -- 用 on conflict 而不是「先查再插」：两台设备同时第一次写入时不会撞唯一键报错，
  -- 后到的那个会走到下面的 revision 检查并拿到 conflict。
  insert into public.vocab_saves (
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
  from public.vocab_saves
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

  update public.vocab_saves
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
revoke all on function public.sync_pull(text) from public;
revoke all on function public.sync_push(
  text, text, text, text, text, text, bigint, bigint, text, integer
) from public;

grant execute on function public.sync_pull(text) to anon, authenticated;
grant execute on function public.sync_push(
  text, text, text, text, text, text, bigint, bigint, text, integer
) to anon, authenticated;

-- 让 PostgREST 立刻识别新函数（否则可能报 "Could not find the function"）
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- 可选：方便你在控制台里看一眼「有几个存档、多大」，但看不到内容
-- ---------------------------------------------------------------------------
-- select vault_id, app, revision, device, updated_at, size_bytes from public.vocab_saves;
