-- pg_cron's calls to the Edge Functions carry the shared secret from Vault.
begin;
select plan(5);

-- seed.sql creates it; an older local database may not have it yet.
select vault.create_secret('local-cron-secret-for-dev-only', 'cron_secret')
 where not exists (select 1 from vault.secrets where name = 'cron_secret');

select isnt(public.invoke_edge_function('reminders'), null, 'the call is queued');

select is(
  (select headers ->> 'x-cron-secret' from net.http_request_queue order by id desc limit 1),
  (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'),
  'it carries the secret from Vault'
);

select is(
  (select url from net.http_request_queue order by id desc limit 1),
  (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/reminders',
  'to the function of this project'
);

-- Without the secret nothing is sent (the function would refuse it anyway).
delete from vault.secrets where name = 'cron_secret';
select is(public.invoke_edge_function('reminders'), null, 'no call without the secret');

select ok(
  not has_function_privilege('authenticated', 'public.invoke_edge_function(text)', 'execute')
    and not has_function_privilege('anon', 'public.invoke_edge_function(text)', 'execute'),
  'users cannot call it'
);

select * from finish();
rollback;
