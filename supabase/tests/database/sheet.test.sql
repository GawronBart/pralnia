-- Stage 4: applying the parsed sheet, unclear entries, limits.
begin;
create extension if not exists pgtap with schema extensions;

select plan(46);

insert into public.admin_emails (email) values ('s900051@student.pg.edu.pl');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c0', 's900050@student.pg.edu.pl'),
  ('00000000-0000-0000-0000-0000000000c1', 's900051@student.pg.edu.pl');
insert into public.rooms (code) values ('9901A'), ('9902A'), ('9902B');

-- Far-future week so real synced data never interferes.
delete from public.schedule_slots where slot_date between '2031-03-03' and '2031-03-09';
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status) values
  ('2031-03-03', 6, 3, '9901a', '9901A', '9901A', 'ok'),   -- will disappear from the sheet
  ('2031-03-05', 6, 3, '9901a', '9901A', '9901A', 'ok');   -- date not in the sheet: kept

-- ---------------------------------------------------------------------------
-- apply_schedule (service role)
-- ---------------------------------------------------------------------------
set local role service_role;
select is(
  public.apply_schedule(
    '[{"slot_date":"2031-03-03","hour":7,"machine":3,"raw_value":"9901a","normalized_value":"9901A","room_code":"9901A","status":"ok","sheet_tab":"P2"},
      {"slot_date":"2031-03-03","hour":8,"machine":4,"raw_value":"9902","normalized_value":"9902","room_code":null,"status":"ambiguous","sheet_tab":"P2"},
      {"slot_date":"2031-03-04","hour":9,"machine":1,"raw_value":"9903c","normalized_value":"9903C","room_code":null,"status":"unknown","sheet_tab":"P1"},
      {"slot_date":"2031-03-04","hour":10,"machine":1,"raw_value":"ss","normalized_value":"SS","room_code":null,"status":"unknown","sheet_tab":"P1"}]'::jsonb,
    '[{"normalized_value":"9902","example_raw":"9902","kind":"ambiguous","candidates":["9902A","9902B"],"occurrences":1},
      {"normalized_value":"9903C","example_raw":"9903c","kind":"unknown","candidates":[],"occurrences":1},
      {"normalized_value":"SS","example_raw":"ss","kind":"unknown","candidates":[],"occurrences":1}]'::jsonb,
    array['2031-03-03', '2031-03-04']::date[]
  ),
  4,
  'apply_schedule stores the parsed slots'
);
select is(
  (select count(*)::int from public.schedule_slots where slot_date = '2031-03-03' and hour = 6),
  0,
  'a slot removed from the sheet is removed (its date is in the sheet)'
);
select is(
  (select count(*)::int from public.schedule_slots where slot_date = '2031-03-05'),
  1,
  'dates no longer in the sheet are kept as history'
);
select is(
  (select candidates from public.sheet_issues where normalized_value = '9902'),
  array['9902A', '9902B'],
  'unclear values are listed with candidates'
);
reset role;

-- ---------------------------------------------------------------------------
-- Residents
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c0","role":"authenticated"}';
select is((select count(*)::int from public.schedule_slots where slot_date = '2031-03-03'), 0,
          'residents do not read the schedule table directly (only through functions)');
select is((select count(*)::int from public.sheet_issues), 0, 'residents cannot read unclear entries');
select is((select count(*)::int from public.sheet_sync_runs), 0, 'residents cannot read sync runs');
select throws_ok(
  $$ select public.resolve_sheet_issue('9902', '9902A') $$, '42501', null, 'residents cannot resolve entries'
);
select throws_ok(
  $$ select * from public.admin_limit_violations('2031-03-03', '2031-03-09') $$, '42501', null,
  'residents cannot list limit violations'
);
select throws_ok(
  $$ select public.apply_schedule('[]'::jsonb, '[]'::jsonb, array[]::date[]) $$, '42501', null,
  'residents cannot write the schedule'
);

-- ---------------------------------------------------------------------------
-- Admin decisions
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select throws_ok(
  $$ select public.resolve_sheet_issue('9902', '9999Z') $$, '22023', null, 'the room must exist'
);
select lives_ok($$ select public.resolve_sheet_issue('9902', '9902B') $$, 'admin maps an ambiguous value to a room');
select is(
  (select room_code || '/' || status from public.schedule_slots where slot_date = '2031-03-03' and hour = 8),
  '9902B/ok',
  'existing slots are fixed right away'
);
select is(
  (select room_code from public.room_aliases where normalized_raw = '9902'),
  '9902B',
  'the decision is remembered for the next syncs'
);
select lives_ok($$ select public.ignore_sheet_issue('SS') $$, 'admin marks a value as not a room');
select is(
  (select resolution from public.sheet_issues where normalized_value = 'SS'),
  'ignored',
  'ignored values leave the list'
);
select is(public.accept_sheet_rooms(array['9903C']), 1, 'admin adds a value from the sheet as a new room');
select is(
  (select room_code || '/' || status from public.schedule_slots where slot_date = '2031-03-04' and hour = 9),
  '9903C/ok',
  'slots of the new room are fixed right away'
);
select throws_ok(
  $$ select public.accept_sheet_rooms(array['SS']) $$, '23514', null, 'only valid room codes can become rooms'
);

reset role;
set local role service_role;
-- A later sync re-sends the ignored value: the decision stays.
select lives_ok(
  $$ select public.apply_schedule('[]'::jsonb,
       '[{"normalized_value":"SS","example_raw":"ss","kind":"unknown","candidates":[],"occurrences":2}]'::jsonb,
       array[]::date[]) $$,
  'a later sync re-sends the value'
);
select is(
  (select resolution || ' ' || occurrences from public.sheet_issues where normalized_value = 'SS'),
  'ignored 2',
  'admin decisions survive the next sync'
);
reset role;

-- ---------------------------------------------------------------------------
-- "Do wyjaśnienia" follows the sheet
-- ---------------------------------------------------------------------------
set local role service_role;
select lives_ok(
  $$ select public.apply_schedule(
       '[{"slot_date":"2031-03-04","hour":11,"machine":1,"raw_value":"9904","normalized_value":"9904","room_code":null,"status":"unknown","sheet_tab":"P1"},
         {"slot_date":"2031-03-04","hour":12,"machine":1,"raw_value":"awaria","normalized_value":"AWARIA","room_code":null,"status":"ignored","sheet_tab":"P1"}]'::jsonb,
       '[{"normalized_value":"9904","example_raw":"9904","kind":"unknown","candidates":[],"occurrences":1},
         {"normalized_value":"9905","example_raw":"9905","kind":"unknown","candidates":[],"occurrences":1}]'::jsonb,
       array['2031-03-04']::date[]) $$,
  'a sync with unknown rooms and a value that is not a room'
);
select is(
  (select status from public.schedule_slots where slot_date = '2031-03-04' and hour = 12),
  'ignored',
  'values that are not rooms are stored as ignored'
);
select is(
  (select count(*)::int from public.sheet_issues where resolved_at is null and normalized_value in ('9904', '9905')),
  2,
  'unknown rooms are listed'
);
reset role;
insert into public.rooms (code) values ('9904');
set local role service_role;
select lives_ok(
  $$ select public.apply_schedule(
       '[{"slot_date":"2031-03-04","hour":11,"machine":1,"raw_value":"9904","normalized_value":"9904","room_code":"9904","status":"ok","sheet_tab":"P1"}]'::jsonb,
       '[]'::jsonb, array['2031-03-04']::date[]) $$,
  'the next sync after the admin added the room'
);
select is(
  (select resolution || '/' || coalesce(resolved_by::text, '-') from public.sheet_issues where normalized_value = '9904'),
  'auto/-',
  'a value that now matches a room leaves the list by itself'
);
select is(
  (select resolution from public.sheet_issues where normalized_value = '9905'),
  'auto',
  'a value gone from the sheet leaves the list'
);
select is(
  (select resolution from public.sheet_issues where normalized_value = 'SS'),
  'ignored',
  'an admin decision is not overwritten'
);
select lives_ok(
  $$ select public.apply_schedule('[]'::jsonb,
       '[{"normalized_value":"9905","example_raw":"9905","kind":"unknown","candidates":[],"occurrences":1}]'::jsonb,
       array[]::date[]) $$,
  'the value comes back to the sheet'
);
select is(
  (select coalesce(resolution, 'open') || '/' || (resolved_at is null) from public.sheet_issues where normalized_value = '9905'),
  'open/true',
  'a value unclear again is listed again'
);
reset role;

-- ---------------------------------------------------------------------------
-- Limit per room: 3 washes a week per person (one wash = one machine for one hour)
-- ---------------------------------------------------------------------------
update public.settings set weekly_washes_per_person = 3;
insert into public.rooms (code) values ('9906A1'), ('9906A2');
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
select '2031-03-06', h, m, '9902A', '9902A', '9902A', 'ok'
  from generate_series(10, 11) as h, (values (3), (4)) as machines(m);           -- 4 washes on Thursday
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
select '2031-03-07', h, 1, '9902A', '9902A', '9902A', 'ok' from generate_series(10, 12) as h; -- 3 on Friday
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
select '2031-03-08', h, 1, '9902B', '9902B', '9902B', 'ok' from generate_series(10, 14) as h; -- 9902B: 1 + 5 of 6
-- Segment 9906A1 + 9906A2: 4 entries as a segment + 1 of 9906A1 on Sunday.
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status, segment_rooms)
select '2031-03-09', h, 1, '9906', '9906', null, 'segment', array['9906A1', '9906A2']
  from generate_series(10, 13) as h;
insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status) values
  ('2031-03-09', 14, 1, '9906A1', '9906A1', '9906A1', 'ok');

select is(
  (select washes || '/' || limit_washes || ' ' || week_start from public.limit_violations('2031-03-03', '2031-03-09')
    where room_code = '9902A'),
  '7/3 2031-03-03',
  'two machines for two hours are 4 washes; the week (Monday-Sunday) is over the room''s limit'
);
select is(
  (select count(*)::int from public.limit_violations('2031-03-03', '2031-03-09') where room_code = '9902B'),
  0,
  'exactly at the limit is fine'
);
select is(
  (select count(*)::int from public.limit_violations('2031-03-03', '2031-03-09') where room_code like '9906%'),
  0,
  'a segment''s entries count for no room'
);
update public.settings set weekly_washes_per_person = null;
select is(
  (select count(*)::int from public.limit_violations('2031-03-03', '2031-03-09')),
  0,
  'a limit set to empty is switched off'
);

-- ---------------------------------------------------------------------------
-- Segment slots
-- ---------------------------------------------------------------------------
insert into public.rooms (code) values ('9907A'), ('9907B'), ('9907A1'), ('9907'), ('9908B');
select throws_ok(
  $$ insert into public.schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status, segment_rooms)
     values ('2031-03-08', 20, 1, '9906', '9906', null, 'segment', array['9906A1']) $$,
  '23514', null, 'a segment slot needs at least two rooms'
);

select throws_ok(
  $$ update public.settings set sheet_url = 'https://evil.example.com/spreadsheets/d/x' $$,
  '23514', null, 'only Google Sheets links can be stored'
);
select ok(exists (select 1 from cron.job where jobname = 'sync-sheet' and schedule = '30 seconds'),
  'the sheet is synced every 30 seconds');

set local role service_role;
delete from public.sheet_sync_runs;
select ok(public.claim_sheet_sync(20) is not null, 'the first sync claim succeeds');
select is(public.claim_sheet_sync(20), null, 'a second claim within the interval is refused');
reset role;
-- A run still in progress (40 s old) blocks the next one; one stuck for 3 minutes does not.
delete from public.sheet_sync_runs;
insert into public.sheet_sync_runs (started_at, status, error) values (now() - interval '40 seconds', 'error', 'w toku');
set local role service_role;
select is(public.claim_sheet_sync(25), null, 'no new run while the previous one is in progress');
reset role;
update public.sheet_sync_runs set started_at = now() - interval '3 minutes';
set local role service_role;
select ok(public.claim_sheet_sync(25) is not null, 'a run stuck for minutes does not block the sync');
reset role;
-- Runs are kept for 7 days.
insert into public.sheet_sync_runs (started_at, finished_at, status) values
  (now() - interval '8 days', now() - interval '8 days', 'unchanged'),
  (now() - interval '6 days', now() - interval '6 days', 'unchanged');
select lives_ok($$ select public.purge_old_sessions() $$, 'the daily purge runs');
select is(
  (select string_agg(extract(day from now() - started_at)::text, ',') from public.sheet_sync_runs
    where started_at < now() - interval '5 days'),
  '6', 'runs older than 7 days are deleted, newer ones stay'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select throws_ok($$ select public.claim_sheet_sync(0) $$, '42501', null, 'users cannot claim syncs');
select lives_ok(
  $$ select public.resolve_sheet_issue('9906', '9906A2') $$, 'admin assigns a segment value to one room'
);
reset role;
select is(
  (select string_agg(distinct status || ':' || room_code || ':' || cardinality(segment_rooms), ',')
     from public.schedule_slots where normalized_value = '9906'),
  'ok:9906A2:0',
  'the alias wins over the segment'
);
reset role;

select * from finish();
rollback;
