-- sync-sheet is callable without a JWT, so its "at most once per 20 s" rule
-- must hold for concurrent calls too: check and insert under one lock.
create function public.claim_sheet_sync(min_interval_seconds integer default 20)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id bigint;
begin
  perform pg_advisory_xact_lock(hashtext('pralnia.sheet_sync'));
  if exists (
    select 1 from public.sheet_sync_runs r
     where r.started_at > clock_timestamp() - make_interval(secs => min_interval_seconds)
  ) then
    return null;
  end if;
  insert into public.sheet_sync_runs (started_at, status, error)
  values (clock_timestamp(), 'error', 'w toku')
  returning id into new_id;
  return new_id;
end;
$$;

revoke execute on function public.claim_sheet_sync(integer) from public, anon, authenticated;
grant execute on function public.claim_sheet_sync(integer) to service_role;
