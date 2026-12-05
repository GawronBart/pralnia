// Reminders with escalation. Called every minute by pg_cron.
// verify_jwt is off, so only calls with the shared secret are served
// (_shared/cron-auth.ts). It only sends what is due, and every notification is
// claimed once in the database before it goes out.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import webpush from "npm:web-push@3.6.7";
import {
  afterWashMessage,
  blockReminderMessage,
  bookingChangedAdminMessage,
  bookingChangedMessage,
  escalationMessage,
  isAllowedPushEndpoint,
  isQuietTime,
  minutesBetween,
  pushFailureDetail,
  quietEndsAt,
  reminderMessage,
  reportMessage,
  toLocale,
  type BlockInfo,
  type Message,
  type QuietHours,
} from "../_shared/reminders.ts";
import { CRON_SECRET_HEADER, cronSecretMatches } from "../_shared/cron-auth.ts";
import { sendEmail } from "./mail.ts";

/**
 * Phones of a room come with their language and get push only; admins get
 * Polish messages and, when no push got through, an email (`email`).
 */
type Recipient = { user_id: string; locale?: string; email?: string | null };

/** A row of block_reminders_due / block_after_due. */
type BlockRow = {
  room_code: string;
  slot_date: string;
  first_hour: number;
  end_hour: number;
  machines: number[];
  booking_ids: string[];
  has_sheet: boolean;
};

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const APP_URL = Deno.env.get("APP_URL") ?? "http://localhost:3000";
// Local tests only: a mock push service, e.g. "http://host.docker.internal:4555/".
const TEST_PUSH_PREFIXES = (Deno.env.get("PUSH_TEST_ENDPOINT_PREFIX") ?? "").split(",").filter(Boolean);

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@localhost",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  // Only pg_cron (verify_jwt is off): the shared secret, see _shared/cron-auth.ts.
  if (!cronSecretMatches(req.headers.get(CRON_SECRET_HEADER), Deno.env.get("CRON_SECRET"))) {
    return new Response("Unauthorized", { status: 401 });
  }
  try {
    return Response.json(await run(new Date()));
  } catch (err) {
    console.error("reminders failed", err);
    return Response.json({ error: String(err) }, { status: 500 });
  }
});

async function run(now: Date) {
  const { data: row, error } = await supabase.from("settings").select("*").single();
  if (error) throw error;
  const settings: QuietHours = {
    quietHoursStart: row.quiet_hours_start,
    quietHoursEnd: row.quiet_hours_end,
  };
  adminCache = null; // the worker may be reused; roles can change between runs
  const sent = { reminders: 0, escalations: 0, reports: 0, blockReminders: 0, afterWash: 0, bookingChanges: 0 };

  // Blocks (a room's hours in a row, from the app and the sheet): one reminder
  // shortly before, also at night. Push to everyone in the room who sees the
  // block.
  const { data: before, error: beforeError } = await supabase.rpc("block_reminders_due");
  if (beforeError) throw beforeError;
  for (const b of (before ?? []) as BlockRow[]) {
    const dispatch = await claimBlock("block_before", b, 0);
    if (!dispatch) continue;
    const info = blockInfo(b);
    await deliver(dispatch, await blockRecipients(b), (p) => blockReminderMessage(info, toLocale(p.locale)));
    sent.blockReminders++;
  }

  // After a block, also at night: "Pranie już wywieszone?" and a few more until
  // the room hangs its laundry.
  const { data: after, error: afterError } = await supabase.rpc("block_after_due");
  if (afterError) throw afterError;
  for (const b of (after ?? []) as (BlockRow & { seq: number })[]) {
    const dispatch = await claimBlock("block_after", b, b.seq);
    if (!dispatch) continue;
    const info = blockInfo(b);
    await deliver(
      dispatch,
      await blockRecipients(b),
      (p) => afterWashMessage(info, b.seq, row.after_wash_max, toLocale(p.locale)),
    );
    sent.afterWash++;
  }

  // Bookings the sheet changed by hand or an admin removed: the people who see
  // the booking, and admins about the sheet changes. During the quiet hours only
  // bookings starting before they end; the rest wait for the morning.
  const quietUntil = quietEndsAt(now, settings);
  const { data: changes, error: changesError } = await supabase.rpc("booking_changes_to_notify", {
    quiet_until: quietUntil?.toISOString(),
  });
  if (changesError) throw changesError;
  for (const b of changes ?? []) {
    const dispatch = await claimBooking("booking_changed", b.booking_id);
    if (!dispatch) continue;
    const info = bookingInfo(b);
    const { data: room } = await supabase.rpc("booking_change_recipients", { booking_id: b.booking_id });
    // Changes made in the sheet also go to admins (with the email fallback); an admin
    // living in that room gets only that one, not the room's message too.
    const toAdmins = b.status === "conflict" || b.status === "removed_in_sheet";
    const admins = toAdmins ? await adminRecipients() : [];
    const adminIds = new Set(admins.map((a) => a.user_id));
    await deliver(
      dispatch,
      ((room ?? []) as Recipient[]).filter((p) => !adminIds.has(p.user_id)),
      (p) => bookingChangedMessage(info, b.status, toLocale(p.locale)),
    );
    if (toAdmins) {
      const message = bookingChangedAdminMessage(info, b.status, b.detail);
      await deliver(dispatch, admins, () => message);
    }
    sent.bookingChanges++;
  }

  // The quiet hours: reminders to collect laundry, escalations and reports wait
  // for their end (the database moves a reminder falling in them to their end).
  if (isQuietTime(now, settings)) return { quiet: true, ...sent };

  // Laundry still on the rack: the first reminder the evening after it was hung
  // up, then after the gaps from the settings; only the last one due (a late run
  // sends one). With reminder number N a message to admins.
  const { data: sessions, error: stateError } = await supabase.rpc("reminder_state");
  if (stateError) throw stateError;
  for (const s of sessions ?? []) {
    const minutes = minutesBetween(new Date(s.started_at), now);
    if (!s.reminded) {
      const dispatch = await claim("reminder", s.session_id, null, s.due_reminder);
      if (dispatch) {
        const { data: residents } = await supabase.rpc("session_recipients", { session_id: s.session_id });
        await deliver(dispatch, residents ?? [], (person) =>
          reminderMessage(s.session_id, s.room_code, minutes, toLocale(person.locale), s.due_reminder),
        );
        sent.reminders++;
      }
    }
    if (s.escalate) {
      const dispatch = await claim("escalation", s.session_id, null, 0);
      if (dispatch) {
        const remindersSoFar = s.reminders_sent + (s.reminded ? 0 : 1);
        const message = escalationMessage(s.session_id, s.room_code, minutes, remindersSoFar);
        await deliver(dispatch, await adminRecipients(), () => message);
        sent.escalations++;
      }
    }
  }

  const { data: reports, error: reportsError } = await supabase.rpc("reports_to_notify");
  if (reportsError) throw reportsError;
  for (const r of reports ?? []) {
    const dispatch = await claim("report", null, r.report_id, 0);
    if (dispatch) {
      const message = reportMessage(r.report_id, r.room_code, r.note);
      await deliver(dispatch, await adminRecipients(), () => message);
      sent.reports++;
    }
  }

  return sent;
}

function bookingInfo(b: { booking_id: string; room_code: string; slot_date: string; first_hour: number; hours: number; machine: number }) {
  return { bookingId: b.booking_id, room: b.room_code, date: b.slot_date, firstHour: b.first_hour, hours: b.hours, machine: b.machine };
}

function blockInfo(b: BlockRow): BlockInfo {
  return {
    room: b.room_code,
    date: b.slot_date,
    firstHour: b.first_hour,
    endHour: b.end_hour,
    machines: b.machines,
    fromSheetOnly: b.has_sheet && b.booking_ids.length === 0,
  };
}

/** Claimed only when someone will get it (checked in the database). */
async function claimBlock(kind: "block_before" | "block_after", b: BlockRow, seq: number) {
  const { data, error } = await supabase.rpc("claim_block_dispatch", {
    kind,
    room_code: b.room_code,
    slot_date: b.slot_date,
    first_hour: b.first_hour,
    end_hour: b.end_hour,
    seq,
    has_sheet: b.has_sheet,
    booking_ids: b.booking_ids,
  });
  if (error) throw error;
  return (data as number | null) ?? null;
}

async function blockRecipients(b: BlockRow): Promise<Recipient[]> {
  const { data, error } = await supabase.rpc("block_recipients", {
    room_code: b.room_code,
    has_sheet: b.has_sheet,
    booking_ids: b.booking_ids,
  });
  if (error) throw error;
  return (data ?? []) as Recipient[];
}

async function claimBooking(kind: "booking_changed", bookingId: string) {
  const { data, error } = await supabase.rpc("claim_booking_dispatch", { kind, booking_id: bookingId });
  if (error) throw error;
  return (data as number | null) ?? null;
}

async function claim(kind: string, sessionId: string | null, reportId: string | null, seq: number) {
  const { data, error } = await supabase.rpc("claim_dispatch", {
    kind,
    session_id: sessionId,
    report_id: reportId,
    seq,
  });
  if (error) throw error;
  return (data as number | null) ?? null;
}

let adminCache: Recipient[] | null = null;
async function adminRecipients(): Promise<Recipient[]> {
  if (!adminCache) {
    const { data, error } = await supabase.rpc("admin_recipients");
    if (error) throw error;
    adminCache = (data ?? []) as Recipient[];
  }
  return adminCache ?? [];
}

/**
 * Push to every device of each person (in their language); an email when no
 * push got through, only to people with an address (admins).
 */
async function deliver(dispatchId: number, recipients: Recipient[], messageFor: (person: Recipient) => Message) {
  for (const person of recipients) {
    const message = messageFor(person);
    const payload = JSON.stringify(message);
    const { data: subs } = await supabase
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", person.user_id);

    let pushed = false;
    for (const sub of subs ?? []) {
      if (!isAllowedPushEndpoint(sub.endpoint, TEST_PUSH_PREFIXES)) {
        await log(dispatchId, person.user_id, "push", "failed", "endpoint not allowed");
        continue;
      }
      try {
        const { status, body } = await sendPush(sub, payload, message.tag);
        if (status >= 200 && status < 300) {
          pushed = true;
          await supabase.from("push_subscriptions").update({ last_success_at: new Date().toISOString() }).eq("id", sub.id);
          await log(dispatchId, person.user_id, "push", "sent", null);
        } else {
          // 404/410: the browser dropped the subscription; forget it.
          if (status === 404 || status === 410) await supabase.from("push_subscriptions").delete().eq("id", sub.id);
          await log(dispatchId, person.user_id, "push", "failed", pushFailureDetail(status, body));
        }
      } catch (err) {
        await log(dispatchId, person.user_id, "push", "failed", String(err).slice(0, 300));
      }
    }

    if (!pushed && person.email) {
      try {
        await sendEmail(person.email, message, APP_URL);
        await log(dispatchId, person.user_id, "email", "sent", null);
      } catch (err) {
        await log(dispatchId, person.user_id, "email", "failed", String(err).slice(0, 300));
      }
    }
  }
}

/**
 * web-push encrypts the payload and signs the VAPID header; the request itself
 * goes out with fetch (web-push's own sender only speaks node:https).
 */
async function sendPush(
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: string,
  tag: string,
): Promise<{ status: number; body: string }> {
  const request = webpush.generateRequestDetails(
    { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
    payload,
    { TTL: 12 * 60 * 60, urgency: "high", topic: tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) },
  );
  const res = await fetch(request.endpoint, {
    method: request.method,
    headers: request.headers as Record<string, string>,
    body: request.body,
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) {
    await res.body?.cancel();
    return { status: res.status, body: "" };
  }
  // The push service explains a refusal in the body (e.g. VAPID key mismatch).
  return { status: res.status, body: await res.text().catch(() => "") };
}

async function log(dispatchId: number, userId: string, channel: "push" | "email", status: "sent" | "failed", detail: string | null) {
  const { error } = await supabase
    .from("notification_deliveries")
    .insert({ dispatch_id: dispatchId, user_id: userId, channel, status, detail });
  if (error) console.error("delivery log failed", error.message);
}
