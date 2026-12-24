-- Existing accounts remain valid; their owners can bind a phone after password login.
alter table public.realm_accounts add column if not exists phone text;
alter table public.realm_accounts add column if not exists recovery_hash text;
create unique index if not exists realm_accounts_phone_unique on public.realm_accounts(app,phone) where phone is not null;
