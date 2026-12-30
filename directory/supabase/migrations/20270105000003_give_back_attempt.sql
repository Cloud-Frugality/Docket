-- A lookup takes its company's place before it knows whether the address is invited, so a burst of lookups at once
-- can't all find room under the count. One that turns out to be invited gives its place back here, under the same
-- lock as take_attempt.
create function public.give_back_attempt(p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_key, 0));
  delete from public.attempts a
  where a.ctid = (select b.ctid from public.attempts b where b.key = p_key order by b.at desc limit 1);
end;
$$;
revoke execute on function public.give_back_attempt(text) from public, anon, authenticated;
grant execute on function public.give_back_attempt(text) to service_role;
