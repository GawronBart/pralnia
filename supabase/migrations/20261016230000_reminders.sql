-- Stage 3: reminders with escalation (web push, email as fallback).
-- pg_cron calls the "reminders" Edge Function every minute; the function
-- decides what is due (supabase/functions/_shared/reminders.ts), claims each
-- notification here exactly once and logs every delivery.

-- ---------------------------------------------------------------------------
-- Push subscriptions (one per browser/device)
-- ---------------------------------------------------------------------------

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text check (char_length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  last_success_at timestamptz
);

create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;

create policy push_subscriptions_own on public.push_subscriptions
  for select to authenticated
  using ((select public.current_user_has_access()) and user_id = (select auth.uid()));
create policy push_subscriptions_delete_own on public.push_subscriptions
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Push endpoints the app sends to. Anything else is refused, so a crafted
-- subscription cannot make the Edge Function call arbitrary URLs (SSRF).
-- Keep in sync with PUSH_HOSTS in supabase/functions/_shared/reminders.ts.
create function public.is_allowed_push_endpoint(endpoint text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/',
    false
  );
$$;

-- Saves (or moves to the current user) the subscription of this browser.
create function public.save_push_subscription(
  endpoint text, p256dh text, auth text, user_agent text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.profiles := public.assert_caller();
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
        user_agent = excluded.user_agent, created_at = now();
end;
$$;

revoke execute on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Dispatch log: one row per notification event, claimed exactly once
-- ---------------------------------------------------------------------------

create table public.notification_dispatches (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('reminder', 'escalation', 'report')),
  session_id uuid references public.drying_sessions (id) on delete cascade,
  report_id uuid references public.still_hanging_reports (id) on delete cascade,
  -- Reminder number (0 = first); 0 for other kinds.
  seq integer not null default 0 check (seq >= 0),
  created_at timestamptz not null default now(),
  check ((kind = 'report') = (report_id is not null)),
  check ((kind = 'report') or session_id is not null)
);

create unique index notification_dispatches_session_uq
  on public.notification_dispatches (session_id, kind, seq) where session_id is not null and kind <> 'report';
create unique index notification_dispatches_report_uq
  on public.notification_dispatches (report_id) where kind = 'report';

create table public.notification_deliveries (
  id bigint generated always as identity primary key,
  dispatch_id bigint not null references public.notification_dispatches (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  channel text not null check (channel in ('push', 'email')),
  status text not null check (status in ('sent', 'failed')),
  detail text check (char_length(detail) <= 300),
  created_at timestamptz not null default now()
);

create index notification_deliveries_dispatch_idx on public.notification_deliveries (dispatch_id);

alter table public.notification_dispatches enable row level security;
alter table public.notification_deliveries enable row level security;
revoke all on public.notification_dispatches, public.notification_deliveries from anon, authenticated;
grant select on public.notification_dispatches, public.notification_deliveries to authenticated;
grant all on public.notification_dispatches, public.notification_deliveries to service_role;

create policy notification_dispatches_admin on public.notification_dispatches
  for select to authenticated using ((select public.is_admin()));
create policy notification_deliveries_admin on public.notification_deliveries
  for select to authenticated using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Helpers for the Edge Function (service role only)
-- ---------------------------------------------------------------------------

-- Active entries with what has been sent so far.
create function public.reminder_state()
returns table (
  session_id uuid,
  room_code text,
  started_at timestamptz,
  reminders_sent integer,
  last_reminder_at timestamptz,
  escalated boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.room_code, d.started_at,
         (select count(*)::integer from public.notification_dispatches n
           where n.session_id = d.id and n.kind = 'reminder'),
         (select max(n.created_at) from public.notification_dispatches n
           where n.session_id = d.id and n.kind = 'reminder'),
         exists (select 1 from public.notification_dispatches n
                  where n.session_id = d.id and n.kind = 'escalation')
    from public.drying_sessions d
   where d.collected_at is null;
$$;

-- Who gets a reminder: residents of the room who could see the entry
-- (joined before it started) and still have access.
create function public.session_recipients(session_id uuid)
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.email
    from public.drying_sessions d
    join public.profiles p on p.room_code = d.room_code and p.room_joined_at <= d.started_at
   where d.id = session_recipients.session_id
     and public.email_has_access(p.email);
$$;

create function public.admin_recipients()
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.email from public.profiles p where p.role = 'admin';
$$;

-- Open "still hanging" reports nobody has been notified about yet.
create function public.reports_to_notify()
returns table (report_id uuid, room_code text, note text, reported_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, d.room_code, r.note, r.reported_at
    from public.still_hanging_reports r
    join public.drying_sessions d on d.id = r.session_id
   where r.resolved_at is null
     and not exists (select 1 from public.notification_dispatches n where n.report_id = r.id);
$$;

-- Claims a notification event; returns null if it was already claimed, so
-- overlapping runs never send the same reminder twice.
create function public.claim_dispatch(kind text, session_id uuid, report_id uuid, seq integer)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id bigint;
begin
  insert into public.notification_dispatches (kind, session_id, report_id, seq)
  values (claim_dispatch.kind, claim_dispatch.session_id, claim_dispatch.report_id, claim_dispatch.seq)
  on conflict do nothing
  returning id into new_id;
  return new_id;
end;
$$;

revoke execute on function
  public.reminder_state(), public.session_recipients(uuid), public.admin_recipients(),
  public.reports_to_notify(), public.claim_dispatch(text, uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function
  public.reminder_state(), public.session_recipients(uuid), public.admin_recipients(),
  public.reports_to_notify(), public.claim_dispatch(text, uuid, uuid, integer)
  to service_role;

select cron.schedule('reminders', '* * * * *', $$ select public.invoke_edge_function('reminders') $$);
