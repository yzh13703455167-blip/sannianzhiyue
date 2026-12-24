begin;

create table public.realm_memoirs (
  realm_id text primary key check (realm_id ~ '^(realm-[0-9]{1,3}|zhuan-[0-9]{1,3}|dou-di)$'),
  content jsonb not null check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 160000),
  published_at timestamptz not null default now()
);

alter table public.realm_memoirs enable row level security;
revoke all on public.realm_memoirs from public, anon, authenticated;
grant select on public.realm_memoirs to anon, authenticated;
grant insert, update on public.realm_memoirs to authenticated;

create policy "Read published realm memoirs"
  on public.realm_memoirs for select to anon, authenticated
  using (published_at <= now());

create policy "Memoir editor creates published cards"
  on public.realm_memoirs for insert to authenticated
  with check ((select auth.jwt()) -> 'app_metadata' ->> 'realm_memoir_editor' = 'true'
              and published_at <= now());
create policy "Memoir editor updates published cards"
  on public.realm_memoirs for update to authenticated
  using ((select auth.jwt()) -> 'app_metadata' ->> 'realm_memoir_editor' = 'true')
  with check ((select auth.jwt()) -> 'app_metadata' ->> 'realm_memoir_editor' = 'true'
              and published_at <= now());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('realm-memoir-images', 'realm-memoir-images', true, 6291456, array['image/webp','image/jpeg','image/png']);

-- Only explicitly published, immutable files are uploaded. Drafts stay on the Mac.
create policy "Memoir editor uploads published images"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'realm-memoir-images'
    and name ~ '^[0-9a-f]{64}\.(webp|jpg|png)$'
    and (select auth.jwt()) -> 'app_metadata' ->> 'realm_memoir_editor' = 'true');

commit;
