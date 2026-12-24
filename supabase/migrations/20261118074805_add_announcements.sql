begin;

create table public.realm_announcements (
  id bigint generated always as identity primary key,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  version text check (char_length(btrim(version)) between 1 and 40),
  published_at timestamptz
);

create index realm_announcements_published_idx
  on public.realm_announcements (published_at desc, id desc)
  where published_at is not null;

alter table public.realm_announcements enable row level security;
revoke all on public.realm_announcements from public, anon, authenticated;
grant select on public.realm_announcements to anon, authenticated;

create policy "Read published announcements"
  on public.realm_announcements for select
  to anon, authenticated
  using (published_at <= now());

commit;
