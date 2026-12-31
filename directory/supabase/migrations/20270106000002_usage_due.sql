-- The provisioner is only called when something is due, so a hosted server's use being due to be read (once a UTC
-- day, after 03:00, when its nightly count has run) counts too, as usageDue says in _shared/rules.ts.
create or replace function public.provisioning_due()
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
           and o.suspension_pushed is distinct from public.organisation_off(o))
      -- A server Docket hosts whose use hasn't been read today.
      or (extract(hour from now() at time zone 'utc') >= 3 and exists (
        select 1 from public.organisations o
         where o.state = 'ready' and o.hosting = 'docket' and o.connection_id is not null
           and (o.usage_read_on is null or o.usage_read_on < (now() at time zone 'utc')::date)));
$$;
revoke execute on function public.provisioning_due() from public, anon, authenticated;
