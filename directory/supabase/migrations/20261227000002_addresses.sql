-- People are found by their own address, not their domain: most clients' IT will never add a DNS record, and
-- two teams at one company each have a Docket of their own. An address leads to an organisation once that
-- organisation has invited it (its server tells the directory) or it set the organisation up. Several
-- organisations for one address are offered to pick from.
create table public.addresses (
  -- sha256 of the address in small letters: the directory keeps no list of who works where.
  address_hash text not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (address_hash, organisation_id)
);
create index addresses_organisation on public.addresses (organisation_id);

alter table public.addresses enable row level security;
revoke all on public.addresses from anon, authenticated;

-- What a server shows to tell the directory who it has invited (its DIRECTORY_SECRET), hashed.
alter table public.organisations add column server_secret_hash text;

drop table public.domains;
