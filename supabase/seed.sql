-- Local development seed (applied by `supabase db reset`). Test data only:
-- the real room list is pasted later in the admin panel.

insert into public.rooms (code) values
  ('101'), ('112B'), ('212A'), ('212B'), ('215A'), ('300'),
  ('401A1'), ('401A2'), ('414A1');

-- Where pg_cron reaches Edge Functions from inside the local database container.
select vault.create_secret('http://api.supabase.internal:8000', 'project_url');
-- The secret pg_cron sends to the Edge Functions (x-cron-secret). Local only:
-- npm run setup:cron puts the same value into supabase/functions/.env.
select vault.create_secret('local-cron-secret-for-dev-only', 'cron_secret');

-- A made-up sheet id: locally the sheet is the fake Google (npm run dev:sheet,
-- the e2e tests). The real link is set in the admin panel; the deployed database
-- does not run this seed.
update public.settings
   set sheet_url = 'https://docs.google.com/spreadsheets/d/1ExampleSheetIdForLocalTests_0123456789abcdef/edit';

-- A link for phones to join locally (/dolacz/lokalny-link-do-testow), valid for a year.
insert into public.invites (token, expires_at) values ('lokalny-link-do-testow', now() + interval '1 year');

-- Test-only admin used by the e2e tests. The real admin address is set in
-- migrations/20261016130000_admin_email.sql.
insert into public.admin_emails (email) values ('s000001@student.pg.edu.pl');
