-- Docket's owners, who run the directory from the Docket Admin app. They sign in to this project's own Auth with
-- their authenticator (aal2). Anyone can make a login here, as setting up an organisation proves an email with
-- one, so only the logins listed here are owners. Added by hand (README).
create table public.owners (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- What owners did through Docket Admin, kept for good.
create table public.owner_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  email text not null default '',
  action text not null,
  organisation_id uuid,
  detail jsonb not null default '{}'
);
create index owner_events_at on public.owner_events (at desc);

alter table public.owners enable row level security;
alter table public.owner_events enable row level security;
revoke all on public.owners, public.owner_events from anon, authenticated;

-- A setup code an owner revoked before it was used.
alter table public.setup_codes add column revoked_at timestamptz;
