-- Consent (art. 6(1)(a) GDPR): which version of the privacy rules a person
-- accepted and when. The app asks again whenever the version changes;
-- withdrawing consent = deleting the account.

alter table public.profiles
  add column privacy_version text check (char_length(privacy_version) <= 20),
  add column privacy_accepted_at timestamptz,
  add constraint profiles_privacy_check check ((privacy_version is null) = (privacy_accepted_at is null));

-- Only for oneself; the time comes from the database clock.
create function public.accept_privacy(version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
begin
  if accept_privacy.version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'Nieznana wersja zasad' using errcode = '22023';
  end if;
  update public.profiles p
     set privacy_version = accept_privacy.version, privacy_accepted_at = now()
   where p.id = me.id;
end;
$$;

revoke execute on function public.accept_privacy(text) from public, anon;
grant execute on function public.accept_privacy(text) to authenticated;
