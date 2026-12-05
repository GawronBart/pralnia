-- Only student accounts of the form s<digits>@student.pg.edu.pl are allowed;
-- other addresses in the domain (e.g. name.surname@student.pg.edu.pl) are not.

create or replace function public.is_allowed_email(email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(lower(email) ~ '^s[0-9]+@student\.pg\.edu\.pl$', false);
$$;

create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if public.is_allowed_email(event -> 'user' ->> 'email') then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', 'Logowanie jest dostępne tylko dla adresów studenckich w formacie s123456@student.pg.edu.pl.'
    )
  );
end;
$$;

-- Re-create the check constraints so existing rows are validated against the
-- stricter rule (replacing the function alone does not re-check them).
alter table public.profiles drop constraint profiles_email_check;
alter table public.profiles add constraint profiles_email_check
  check (email = lower(email) and public.is_allowed_email(email));

alter table public.admin_emails drop constraint admin_emails_email_check;
alter table public.admin_emails add constraint admin_emails_email_check
  check (email = lower(email) and public.is_allowed_email(email));
