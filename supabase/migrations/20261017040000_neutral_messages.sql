-- Gender-neutral wording of messages shown to users (same logic as before).

create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  email text := event -> 'user' ->> 'email';
begin
  if not public.is_allowed_email(email) then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403,
      'message', 'Logowanie jest dostępne tylko dla adresów studenckich w formacie s123456@student.pg.edu.pl.'
    ));
  end if;
  if not public.email_has_access(email) then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403,
      'message', 'Aplikacja jest w fazie testów – dostęp mają tylko osoby z listy testerów.'
    ));
  end if;
  return '{}'::jsonb;
end;
$$;

create or replace function public.hook_custom_access_token(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  user_email text;
begin
  select u.email into user_email from auth.users u where u.id = (event ->> 'user_id')::uuid;
  if user_email is null or not public.email_has_access(user_email) then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403,
      'message', 'Aplikacja jest w fazie testów – dostęp mają tylko osoby z listy testerów.'
    ));
  end if;
  return jsonb_build_object('claims', event -> 'claims');
end;
$$;

create or replace function public.report_still_hanging(session_id uuid, note text default null, photo_path text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller(report_still_hanging.photo_path);
  s public.drying_sessions;
  new_id uuid;
begin
  select * into s from public.drying_sessions d where d.id = report_still_hanging.session_id;
  if s.id is null or s.collected_at is null or s.collected_at < now() - interval '48 hours' then
    raise exception 'Można zgłaszać tylko wpisy zamknięte w ciągu ostatnich 48 h'
      using errcode = '22023';
  end if;
  insert into public.still_hanging_reports (session_id, reported_by, note, photo_path)
  values (s.id, me.id, nullif(btrim(report_still_hanging.note), ''), report_still_hanging.photo_path)
  returning id into new_id;
  return new_id;
exception
  when unique_violation then
    raise exception 'Ten wpis jest już zgłoszony z tego konta' using errcode = '23505';
end;
$$;
