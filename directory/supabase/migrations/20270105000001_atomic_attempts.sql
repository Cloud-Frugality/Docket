-- Counting a public call and noting it are one step, so a burst of calls at once can't all slip under the limit.
-- The lock is per key and lasts the transaction, so calls about different keys never wait on each other.
create function public.take_attempt(p_key text, p_limit int, p_seconds int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_key, 0));
  if (select count(*) from public.attempts a where a.key = p_key and a.at >= now() - make_interval(secs => p_seconds)) >= p_limit then
    return false;
  end if;
  insert into public.attempts (key) values (p_key);
  return true;
end;
$$;
revoke execute on function public.take_attempt(text, int, int) from public, anon, authenticated;
grant execute on function public.take_attempt(text, int, int) to service_role;
