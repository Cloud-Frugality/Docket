-- Reference schema (spec step 0.3). REFERENCE ONLY: never run this anywhere.
--
-- Captured 2026-10-31 by read-only catalog queries against the OLD Supabase
-- project (ocesnkhpmoczwrodgwqe), limited to the objects step 1 keeps. The live
-- catalog was used rather than the old migration files because the two had
-- drifted (135 migrations applied live against 153 files, under different
-- names). The fresh migrations in supabase/migrations/ were written from this,
-- with the step 1 changes applied (people merged into profiles, resourcing
-- columns dropped, audit log removed).

-- ---------------------------------------------------------------- enums
create type industry as enum ('Finance','Healthcare','Insurance','Retail','Telecommunications','Logistics','Technology','Energy','Public Sector','Tourism','Banking');
create type engagement_type as enum ('Professional Services','Managed Services','Proof of Concept','Proof of Value');
create type resource_level as enum ('Graduate','Junior','Intermediate','Senior','Principal','Architect','Oversight'); -- unused by kept tables

-- ---------------------------------------------------------------- people and logins
create table auth_profiles (
  id uuid not null default gen_random_uuid() primary key,
  created_at timestamptz not null default now(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null,
  status text not null default 'active',            -- 'active' | 'disabled' | 'revoked'
  expires_at date,
  created_by uuid references auth.users(id) on delete set null
);

create table resources (                             -- the PERSON record (login optional)
  id uuid not null default gen_random_uuid() primary key,
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  first_name text not null,
  last_name text not null,
  resource_type text not null default 'Permanent',   -- resourcing
  availability_percentage integer not null default 100 check (availability_percentage between 0 and 100), -- resourcing
  resource_level text not null default 'Unspecified',-- resourcing
  resource_team text not null default 'Unspecified', -- resourcing
  status text not null default 'Active',
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  resource_role text not null default '',            -- resourcing
  rate_card_standard boolean not null default false, -- resourcing (rate card a person follows)
  rate_card_client_id uuid references clients(id) on delete set null,
  rate_card_role text,
  rate_card_level text,
  user_id uuid references auth.users(id) on delete set null,
  line_manager_resource_id uuid references resources(id) on delete set null check (line_manager_resource_id is null or line_manager_resource_id <> id),
  email text,
  ai_polish_on_save boolean not null default false,
  rate_card_engagement_type text check (rate_card_engagement_type is null or rate_card_engagement_type in ('Professional Services','Managed Services','Proof of Concept','Proof of Value')),
  country_code char(2) not null default 'ZA',
  check (not (rate_card_standard and rate_card_client_id is not null))
);
create unique index resources_user_id_key on resources (user_id) where user_id is not null;
create unique index resources_email_key on resources (lower(email)) where email is not null;
create index resources_line_manager_idx on resources (line_manager_resource_id);

-- ---------------------------------------------------------------- RBAC
create table access_roles (
  id uuid not null default gen_random_uuid() primary key,
  name text not null unique,
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  created_by uuid,
  updated_by uuid,
  enabled boolean not null default true,
  landing_path text
);
create table access_role_permissions (
  role_id uuid not null references access_roles(id) on delete cascade,
  entity text not null,
  read_level smallint not null default 0 check (read_level between 0 and 2),
  write_level smallint not null default 0 check (write_level between 0 and 2),
  delete_level smallint not null default 0 check (delete_level between 0 and 2),
  primary key (role_id, entity)
);
create table user_access_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role_id uuid not null references access_roles(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (user_id, role_id)
);
create index user_access_roles_role_id_idx on user_access_roles (role_id);

-- Live roles: Administrator (system, every entity 2/2/2 except Reports 2/0/0),
-- Sales Manager, Project Manager, User (landing /timesheets). Entities in use:
-- Assign Resource, Bug Reports, Clients, Cost Structure, Documents, Engagements,
-- Feature Requests, Features, Holidays, Opportunities, Opportunity Approvals,
-- Rate Cards, Reports, Resource Templates, Resources, Skillsets, Timesheet
-- Approvals, Timesheets, Users & Access Roles.

-- ---------------------------------------------------------------- clients and engagements
create table clients (
  id uuid not null default gen_random_uuid() primary key,
  company_name text not null unique,
  country_code char(2) not null,
  status text not null default 'Active' check (status in ('Active','Inactive')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz default now(),
  industry industry not null,
  relationship_owner_resource_id uuid references resources(id) on delete set null,
  technical_owner_resource_id uuid references resources(id) on delete set null
);
create index idx_clients_relationship_owner_resource_id on clients (relationship_owner_resource_id);
create index idx_clients_technical_owner_resource_id on clients (technical_owner_resource_id);

create table engagements (
  id uuid not null default gen_random_uuid() primary key,
  client_id uuid not null references clients(id) on delete cascade,
  engagement_name text not null,
  status text not null default 'Pipeline' check (status in ('Pipeline','Active','Inactive','Cancelled','On-hold')),
  start_date date not null,
  end_date date not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz default now(),
  engagement_type engagement_type not null,
  country_code char(2) not null,
  is_disabled boolean not null default false,
  cascade_disabled boolean not null default false,
  rate_card_id uuid references rate_cards(id) on delete set null,          -- resourcing (seat pricing)
  archived_at timestamptz,
  cost_structure_saved_at timestamptz,                                     -- resourcing
  allow_timesheets boolean not null default true,                          -- timesheets
  check (end_date >= start_date)
);
create index idx_engagements_dates on engagements (start_date, end_date);
create index idx_engagements_client on engagements (client_id);

create table engagement_administrators (
  engagement_id uuid not null references engagements(id) on delete cascade,
  resource_id uuid not null references resources(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  primary key (engagement_id, resource_id)
);
create index engagement_administrators_resource_idx on engagement_administrators (resource_id);

-- ---------------------------------------------------------------- rate cards
create table rate_cards (
  id uuid not null default gen_random_uuid() primary key,
  effective_from date not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  effective_to date not null,
  client_id uuid references clients(id) on delete cascade,
  status text not null default 'Draft' check (status in ('Draft','Active','Inactive')),
  engagement_type text check (engagement_type is null or engagement_type in ('Professional Services','Managed Services','Proof of Concept','Proof of Value')),
  check (effective_to is null or effective_to >= effective_from),
  exclude using gist (coalesce(engagement_type, '') with =, daterange(effective_from, effective_to, '[]') with &&)
    where (status = 'Active' and client_id is null)
);
create index rate_cards_client_idx on rate_cards (client_id);
create table rate_card_entries (
  id uuid not null default gen_random_uuid() primary key,
  rate_card_id uuid not null references rate_cards(id) on delete cascade,
  resource_role text not null,
  resource_level text not null,
  cost_rate numeric not null default 0,
  sell_rate numeric not null default 0,
  unique (rate_card_id, resource_role, resource_level)
);
create index rate_card_entries_card_idx on rate_card_entries (rate_card_id);

-- ---------------------------------------------------------------- documents (same shape x3, plus resource_documents and opportunity_documents)
create table client_documents (
  id uuid not null default gen_random_uuid() primary key,
  client_id uuid not null references clients(id) on delete cascade,
  file_name text not null,
  content_type text not null,
  size_bytes bigint not null,
  storage_path text not null unique,
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  document_type text not null default 'Other',
  status text not null default 'Final' check (status in ('Draft','Final','Signed')),
  reference text,
  effective_from date,
  effective_to date,
  note text,
  family_id uuid not null default gen_random_uuid(),
  version integer not null default 1 check (version >= 1),
  archived_at timestamptz,
  archived_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  check (effective_to is null or effective_from is null or effective_to >= effective_from)
);
create index client_documents_family_idx on client_documents (family_id, version desc);
create unique index client_documents_family_version_key on client_documents (family_id, version);
create index client_documents_client_id_idx on client_documents (client_id, created_at desc);
-- engagement_documents: identical, keyed engagement_id -> engagements.
-- feature_request_documents: identical, keyed feature_request_id -> feature_requests.

-- view document_register: union of engagement, opportunity and client files joined to
-- their record and client, plus is_latest / version_count windowed per (record, family_id).

-- Buckets (private): client-documents, engagement-documents, feature-request-documents
-- (20 MB, PDF/Word/Excel), bug-screenshots (5 MB, png/jpeg/webp/gif); also
-- opportunity-documents and resource-documents (dropped).

-- ---------------------------------------------------------------- feedback
create sequence bug_reports_ref_seq;
create table bug_reports (
  id uuid not null default gen_random_uuid() primary key,
  ref_number bigint not null default nextval('bug_reports_ref_seq'),
  reference text default ('BUG-' || lpad(ref_number::text, 4, '0')),
  title text not null, location text not null, defect_type text not null,
  severity text not null, browser text not null,
  status text not null default 'Open',
  description text not null, steps_to_reproduce text, screenshot_path text,
  route text, user_agent text, viewport text,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz, updated_by uuid
);
create unique index bug_reports_reference_idx on bug_reports (reference);
create index bug_reports_status_idx on bug_reports (status);
create index bug_reports_created_at_idx on bug_reports (created_at desc);

create sequence feature_requests_ref_seq;
create table feature_requests (
  id uuid not null default gen_random_uuid() primary key,
  ref_number bigint not null default nextval('feature_requests_ref_seq'),
  reference text default ('FR-' || lpad(ref_number::text, 4, '0')),
  title text not null, area text not null, feature_type text not null, impact text,
  description text not null, description_original text,
  status text not null default 'Open',
  vote_count integer not null default 0,
  requested_by uuid, created_at timestamptz not null default now(),
  updated_at timestamptz, updated_by uuid
);
create unique index feature_requests_reference_idx on feature_requests (reference);
create index feature_requests_status_idx on feature_requests (status);
create index feature_requests_votes_idx on feature_requests (vote_count desc, created_at desc);
create table feature_request_votes (
  id uuid not null default gen_random_uuid() primary key,
  feature_request_id uuid not null references feature_requests(id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  unique (feature_request_id, user_id)
);

-- ---------------------------------------------------------------- preferences, AI, rate limiting
create table user_preferences (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null check (char_length(key) between 1 and 200),
  value text not null check (char_length(value) <= 50000),
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);
create table preference_defaults (
  key text not null primary key check (char_length(key) between 1 and 200),
  value text not null check (char_length(value) <= 50000),
  updated_by uuid, updated_at timestamptz not null default now()
);
create table ai_settings (
  id boolean not null default true primary key check (id),
  org_context text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create table rate_limit_buckets (
  key text not null primary key,
  tokens double precision not null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- functions (bodies abridged where they touch dropped tables)
-- handle_new_auth_user(): AFTER INSERT ON auth.users -> insert auth_profiles(user_id, display_name, 'active')
--   display_name = raw_user_meta_data display_name | full_name | email local part | 'Unknown'.
-- caller_permission_levels(p_user, p_entity): max read/write/delete level over the user's ENABLED roles,
--   zero when auth_profiles.status in ('disabled','revoked').
-- other_active_administrators(p_exclude_user, p_exclude_role): count of active people holding
--   Users & Access Roles write through an enabled role (last-administrator guard).
-- replace_role_permissions(role, jsonb rows), replace_user_roles(user, role ids, actor),
-- replace_engagement_administrators(engagement, resource ids, actor): delete + insert in one call.
-- save_rate_card(...): upsert card + replace entries (+ rate_card_entry_skills, dropped).
-- archive_engagement(engagement, actor): closed seats then archived or purged (seats dropped).
-- verified_mfa_users(), purge_unverified_mfa_factors(user): MFA helpers over auth.mfa_factors.
-- disable_expired_users(): hourly pg_cron job 'disable-expired-users'; bans + disables past expires_at.
-- rate_limit_take(key, capacity, refill_per_sec): token bucket.
-- sync_feature_request_vote_count(): trigger keeping feature_requests.vote_count.
-- notify_invalidate(): FOR EACH STATEMENT trigger -> realtime.send({table}, 'change', 'app:invalidate', private)
--   on clients, engagements, engagement_documents, client_documents, engagement_administrators,
--   resources, access_roles, access_role_permissions, user_access_roles (and dropped tables).
-- app_today(): (now() at time zone 'Africa/Johannesburg')::date.
-- rls_auto_enable(): event trigger 'ensure_rls' enabling RLS on every new public table.

-- ---------------------------------------------------------------- RLS
-- RLS enabled on every public table; the only policies were redundant service_role ALL
-- policies on 4 tables. The browser never reads tables directly; Edge Functions use the
-- service key. realtime.messages: authenticated may SELECT where topic = 'app:invalidate'
-- and extension = 'broadcast'.

-- ---------------------------------------------------------------- auth configuration (dashboard, not SQL)
-- Email provider only; sign-ups disabled (invite-only); mandatory TOTP MFA in the app;
-- mailer_otp_length 6, mailer_otp_exp 900. Recovery template carries {{ .Token }};
-- invite template links to {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite.
-- site_url http://localhost:5173 on dev.
