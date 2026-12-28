-- One setup makes one organisation, however many of its calls arrive at once: the database holds it to that.
alter table public.organisations add column setup_id uuid references public.setups (id) on delete set null;
update public.organisations o set setup_id = s.id from public.setups s where s.organisation_id = o.id;
create unique index organisations_one_per_setup on public.organisations (setup_id) where setup_id is not null;

-- Supabase's consent, once given, waits here for the app that started the setup. The browser that gave it is
-- sent back to Docket with a one-time value (kept as its hash), and only the app holding the setup's token can
-- turn it into an organisation, so a consent link passed to someone else builds nothing for whoever passed it.
alter table public.pending_connections
  add column approved_at timestamptz,
  add column finish_hash text unique,
  add column supabase_org text,
  add column access_token text,
  add column refresh_token text,
  add column expires_at timestamptz;

-- Whether a key is already at its limit, without counting this as one: for limits counted only on some answers.
create function public.attempts_over(p_key text, p_limit int, p_seconds int)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) >= p_limit from public.attempts a where a.key = p_key and a.at >= now() - make_interval(secs => p_seconds);
$$;
revoke execute on function public.attempts_over(text, int, int) from public, anon, authenticated;
grant execute on function public.attempts_over(text, int, int) to service_role;
