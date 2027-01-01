-- A connection Supabase stopped honouring (the client removed Docket's app, or the grant ended): when it was
-- first refused and when it was last tried, so it is asked at most hourly until it works again or is reconnected.
alter table public.connections
  add column lost_at timestamptz,
  add column lost_tried_at timestamptz;

-- A reconnect link Docket Admin gave an organisation on its own Supabase: only its hash, and until when it works.
alter table public.organisations
  add column reconnect_hash text unique,
  add column reconnect_expires_at timestamptz;

-- A consent screen opened from a reconnect link names the organisation whose connection it gives back.
alter table public.pending_connections
  add column organisation_id uuid references public.organisations (id) on delete cascade;
