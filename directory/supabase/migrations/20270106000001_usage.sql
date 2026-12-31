-- What each organisation Docket hosts stores and downloads, read once a day from its server by the provisioner,
-- and Docket's own changes to its allowance. Numbers only: never a name, file or person.

-- The day its server was last read, so it is read once a day.
alter table public.organisations add column usage_read_on date;

create table public.usage_days (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  day date not null,
  stored_bytes bigint not null,
  objects_bytes bigint,
  people integer not null,
  allowance_bytes bigint,
  extra_on boolean not null default false,
  extra_max_gb integer not null default 0,
  downloads integer not null default 0,
  download_bytes bigint not null default 0,
  primary key (organisation_id, day)
);

-- Gigabytes added to (or taken from) an organisation's allowance by Docket's owners, with why and until when.
create table public.storage_adjustments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  gb integer not null check (gb <> 0),
  reason text not null check (length(reason) between 1 and 200),
  -- The last day it counts; null for good.
  ends_on date,
  made_by uuid,
  made_by_email text not null default '',
  made_at timestamptz not null default now(),
  ended_at timestamptz
);
create index storage_adjustments_organisation on public.storage_adjustments (organisation_id);

alter table public.usage_days enable row level security;
alter table public.storage_adjustments enable row level security;
revoke all on public.usage_days, public.storage_adjustments from anon, authenticated;
