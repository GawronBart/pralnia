-- A push endpoint may only move to another account when the request carries
-- the same encryption keys, i.e. comes from the same browser (someone else
-- logged in on it). Knowing another user's endpoint URL is not enough to take
-- it over and silence their reminders.

create or replace function public.save_push_subscription(
  endpoint text, p256dh text, auth text, user_agent text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
  changed integer;
begin
  if not public.is_allowed_push_endpoint(save_push_subscription.endpoint) then
    raise exception 'Nieobsługiwana usługa powiadomień' using errcode = '22023';
  end if;
  if char_length(save_push_subscription.p256dh) > 200 or char_length(save_push_subscription.auth) > 100 then
    raise exception 'Nieprawidłowa subskrypcja' using errcode = '22023';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (me.id, save_push_subscription.endpoint, save_push_subscription.p256dh,
          save_push_subscription.auth, left(save_push_subscription.user_agent, 300))
  on conflict on constraint push_subscriptions_endpoint_key do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, created_at = now()
    where push_subscriptions.user_id = excluded.user_id
       or (push_subscriptions.p256dh = excluded.p256dh and push_subscriptions.auth = excluded.auth);

  get diagnostics changed = row_count;
  if changed = 0 then
    raise exception 'Ta subskrypcja należy do innego konta' using errcode = '22023';
  end if;
end;
$$;
