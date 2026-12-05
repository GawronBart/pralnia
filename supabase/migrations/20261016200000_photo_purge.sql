-- GDPR retention: photos are deleted after settings.photo_retention_days
-- (max 7), closed entries after settings.session_retention_days.
-- Files must be deleted through the Storage API, so pg_cron calls the
-- "purge-photos" Edge Function; the database only lists and forgets paths.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create function public.photos_due_for_purge(max_rows integer default 500)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
    from storage.objects o
   where o.bucket_id = 'drying-photos'
     and o.created_at < now() - make_interval(days => (select s.photo_retention_days from public.settings s))
   order by o.created_at
   limit max_rows;
$$;

create function public.forget_purged_photos(paths text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.drying_sessions
     set photo_path = case when photo_path = any (paths) then null else photo_path end,
         collected_photo_path = case when collected_photo_path = any (paths) then null else collected_photo_path end,
         photos_deleted_at = now()
   where photo_path = any (paths) or collected_photo_path = any (paths);
  update public.still_hanging_reports set photo_path = null where photo_path = any (paths);
end;
$$;

-- Closed entries (and their reports) past the history retention. Entries
-- still on the rack are never deleted.
create function public.purge_old_sessions()
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.drying_sessions d
     where d.collected_at is not null
       and d.collected_at < now() - make_interval(days => (select s.session_retention_days from public.settings s))
    returning 1
  )
  select count(*)::integer from gone;
$$;

revoke execute on function public.photos_due_for_purge(integer), public.forget_purged_photos(text[]),
  public.purge_old_sessions()
  from public, anon, authenticated;
grant execute on function public.photos_due_for_purge(integer), public.forget_purged_photos(text[]),
  public.purge_old_sessions()
  to service_role;

-- Calls an Edge Function of this project. The base URL lives in Vault as
-- "project_url" (local value in seed.sql; set it per environment).
create function public.invoke_edge_function(name text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_url text;
  request_id bigint;
begin
  select decrypted_secret into base_url from vault.decrypted_secrets where vault.decrypted_secrets.name = 'project_url';
  if base_url is null then
    raise warning 'Vault secret project_url is missing; % not called', invoke_edge_function.name;
    return null;
  end if;
  select net.http_post(
    url := base_url || '/functions/v1/' || invoke_edge_function.name,
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := '{}'::jsonb
  ) into request_id;
  return request_id;
end;
$$;

revoke execute on function public.invoke_edge_function(text) from public, anon, authenticated;

select cron.schedule('purge-photos', '15 * * * *', $$ select public.invoke_edge_function('purge-photos') $$);
select cron.schedule('purge-old-sessions', '30 3 * * *', $$ select public.purge_old_sessions() $$);
