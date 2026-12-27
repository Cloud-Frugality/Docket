-- The directory: which server each client organisation has, and how it was set up.
-- No client's documents, people or settings are kept here; those are on the client's own project.
-- Everything is reached through the directory's Edge Functions with the secret key: RLS on, no policies.

-- A Supabase organisation Docket may manage through its OAuth app: Docket's own, where hosted
-- clients go ('hosting'), or a client's own ('client'). Tokens are sealed by the functions.
create table public.connections (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('hosting', 'client')),
  supabase_org text not null,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create unique index connections_one_hosting on public.connections (purpose) where purpose = 'hosting';

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  hosting text not null check (hosting in ('docket', 'own')),
  connection_id uuid references public.connections (id),
  region text not null default 'eu-west-1',
  project_ref text unique,
  server_url text,
  publishable_key text,
  -- waiting and setting_up are a new project being built; ready is in use.
  state text not null default 'waiting' check (state in ('waiting', 'setting_up', 'ready', 'failed')),
  -- auto: the provisioner brings it to each new server release. manual: someone deploys by hand (the live NTT project).
  upgrades text not null default 'auto' check (upgrades in ('auto', 'manual')),
  step text,
  detail jsonb not null default '{}',
  error text,
  attempts int not null default 0,
  server_version text,
  -- Switched off by Docket (directory-admin.mjs suspend), or past the end of what it has paid for. Either way
  -- its people can't sign in, the app stops, and its own server refuses every caller. Nothing is deleted.
  suspended_at timestamptz,
  suspended_note text not null default '',
  licensed_until timestamptz,
  -- Whether the organisation's own server was last told it is off (true) or on (false); null until it is told.
  suspension_pushed boolean,
  admin_email text not null,
  admin_first_name text not null default '',
  admin_last_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A domain routes sign-ins only once proved with its TXT record, and then for one organisation alone.
create table public.domains (
  domain text not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  token text not null,
  verified_at timestamptz,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (domain, organisation_id)
);
create unique index domains_one_owner on public.domains (domain) where verified_at is not null;

-- Codes Docket gives a new client to set up with. Only the hash is kept; the code is shown once.
create table public.setup_codes (
  code_hash text primary key,
  note text not null default '',
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- Someone setting up an organisation: the code they used, the email they proved, and the token
-- (kept as a hash) their app sends for each later step.
create table public.setups (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null references public.setup_codes (code_hash),
  email text not null,
  first_name text not null,
  last_name text not null,
  organisation_name text not null,
  email_confirmed_at timestamptz,
  token_hash text unique,
  region text not null default 'eu-west-1',
  organisation_id uuid references public.organisations (id),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Someone on Supabase's consent screen: the PKCE verifier waiting for its code. A client's admin
-- connecting their own organisation has a setup; connecting Docket's own (for hosting) has none.
create table public.pending_connections (
  state text primary key,
  verifier text not null,
  setup_id uuid references public.setups (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Each server release is one bundle in the server-releases bucket: its migrations and functions.
create table public.server_releases (
  version text primary key,
  path text not null,
  created_at timestamptz not null default now()
);

-- The public calls, counted to slow down anyone guessing.
create table public.attempts (
  key text not null,
  at timestamptz not null default now()
);
create index attempts_key_at on public.attempts (key, at);

alter table public.connections enable row level security;
alter table public.organisations enable row level security;
alter table public.domains enable row level security;
alter table public.setup_codes enable row level security;
alter table public.setups enable row level security;
alter table public.pending_connections enable row level security;
alter table public.server_releases enable row level security;
alter table public.attempts enable row level security;
revoke all on public.connections, public.organisations, public.domains, public.setup_codes,
  public.setups, public.pending_connections, public.server_releases, public.attempts from anon, authenticated;

-- The server releases are private; the app's installer and updates are public, as on the old live project.
insert into storage.buckets (id, name, public) values ('server-releases', 'server-releases', false);
insert into storage.buckets (id, name, public) values ('releases', 'releases', true);

-- The provisioner runs every minute while there is work: a new organisation, or one behind the latest release.
-- project_url and cron_secret are set once in the Vault, by hand (README).
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Whether an organisation is switched off now: suspended, or past its end date.
create function public.organisation_off(o public.organisations)
returns boolean
language sql
stable
set search_path = ''
as $$
  select o.suspended_at is not null or coalesce(o.licensed_until < now(), false);
$$;
revoke execute on function public.organisation_off(public.organisations) from public, anon, authenticated;

create function public.provisioning_due()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.organisations where state in ('waiting', 'setting_up'))
      or exists (
        select 1 from public.organisations o
         where o.state = 'ready' and o.upgrades = 'auto'
           and o.server_version is distinct from (select max(version) from public.server_releases))
      -- A server Docket can reach that hasn't been told it was switched off or on.
      or exists (
        select 1 from public.organisations o
         where o.state = 'ready' and o.connection_id is not null
           and o.suspension_pushed is distinct from public.organisation_off(o));
$$;
revoke execute on function public.provisioning_due() from public, anon, authenticated;

select cron.schedule('provisioner', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/provisioner',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) where public.provisioning_due();
$$);

-- Attempts older than a day are no use to anyone.
select cron.schedule('trim-attempts', '30 2 * * *', $$ delete from public.attempts where at < now() - interval '1 day' $$);
