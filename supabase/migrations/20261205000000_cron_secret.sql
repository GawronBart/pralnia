-- The Edge Functions pg_cron calls (reminders, sync-sheet, purge-photos) no
-- longer answer anyone: each call carries a shared secret in the x-cron-secret
-- header. It lives in Vault as "cron_secret" (local value in seed.sql; set it
-- per environment) and as the function secret CRON_SECRET.
create or replace function public.invoke_edge_function(name text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_url text;
  secret text;
  request_id bigint;
begin
  select decrypted_secret into base_url from vault.decrypted_secrets where vault.decrypted_secrets.name = 'project_url';
  select decrypted_secret into secret from vault.decrypted_secrets where vault.decrypted_secrets.name = 'cron_secret';
  if base_url is null or secret is null then
    raise warning 'Vault secret project_url or cron_secret is missing; % not called', invoke_edge_function.name;
    return null;
  end if;
  select net.http_post(
    url := base_url || '/functions/v1/' || invoke_edge_function.name,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret),
    body := '{}'::jsonb
  ) into request_id;
  return request_id;
end;
$$;

revoke execute on function public.invoke_edge_function(text) from public, anon, authenticated;
