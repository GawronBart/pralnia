-- Sheet matching after the real room list:
-- * slots whose value is not a room number at all (e.g. "ss") are stored as
--   'ignored' and never become an issue;
-- * apply_schedule() keeps "do wyjaśnienia" in step with the sheet: an open
--   issue the latest sync no longer reports (it now matches a room or alias,
--   is ignored, or is gone from the sheet) is resolved automatically ('auto'),
--   and an issue resolved earlier that is unclear again is reopened, unless an
--   admin marked it "not a room".

alter table public.schedule_slots drop constraint schedule_slots_status_check;
alter table public.schedule_slots add constraint schedule_slots_status_check
  check (status in ('ok', 'unknown', 'ambiguous', 'ignored'));

alter table public.sheet_issues drop constraint sheet_issues_resolution_check;
alter table public.sheet_issues add constraint sheet_issues_resolution_check
  check (resolution in ('alias', 'room', 'ignored', 'auto'));

create or replace function public.apply_schedule(slots jsonb, issues jsonb, dates date[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed integer;
begin
  delete from public.schedule_slots s
   where s.slot_date = any (dates)
     and not exists (
       select 1 from jsonb_to_recordset(slots) as x(slot_date date, hour smallint, machine smallint)
        where x.slot_date = s.slot_date and x.hour = s.hour and x.machine = s.machine
     );

  insert into public.schedule_slots
    (slot_date, hour, machine, raw_value, normalized_value, room_code, status, sheet_tab, synced_at)
  select x.slot_date, x.hour, x.machine, x.raw_value, x.normalized_value, x.room_code, x.status, x.sheet_tab, now()
    from jsonb_to_recordset(slots) as x(
      slot_date date, hour smallint, machine smallint, raw_value text, normalized_value text,
      room_code text, status text, sheet_tab text
    )
  on conflict (slot_date, hour, machine) do update
    set raw_value = excluded.raw_value, normalized_value = excluded.normalized_value,
        room_code = excluded.room_code, status = excluded.status, sheet_tab = excluded.sheet_tab,
        synced_at = excluded.synced_at;
  get diagnostics changed = row_count;

  -- Issues reported by this sync. One resolved earlier is reopened (the alias
  -- or room behind it is gone), except an admin's "not a room".
  insert into public.sheet_issues as i (normalized_value, example_raw, kind, candidates, occurrences)
  select x.normalized_value, x.example_raw, x.kind, coalesce(x.candidates, '{}'), x.occurrences
    from jsonb_to_recordset(issues) as x(
      normalized_value text, example_raw text, kind text, candidates text[], occurrences integer
    )
  on conflict (normalized_value) do update
    set example_raw = excluded.example_raw, kind = excluded.kind, candidates = excluded.candidates,
        occurrences = excluded.occurrences, last_seen = now(),
        resolution = case when i.resolution = 'ignored' then i.resolution end,
        resolved_at = case when i.resolution = 'ignored' then i.resolved_at end,
        resolved_by = case when i.resolution = 'ignored' then i.resolved_by end;

  -- Open issues this sync no longer reports are settled.
  update public.sheet_issues i
     set resolution = 'auto', resolved_at = now(), resolved_by = null
   where i.resolved_at is null
     and not exists (
       select 1 from jsonb_to_recordset(issues) as x(normalized_value text)
        where x.normalized_value = i.normalized_value
     );
  return changed;
end;
$$;

revoke execute on function public.apply_schedule(jsonb, jsonb, date[]) from public, anon, authenticated;
grant execute on function public.apply_schedule(jsonb, jsonb, date[]) to service_role;
