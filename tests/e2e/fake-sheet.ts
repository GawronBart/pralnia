// The fake Google for the bookings and sheet sync e2e tests (npm run
// setup:google-test): the real sheet's two tabs (P1 = machines 1 and 2 by the
// window, P2 = 3 and 4 by the door) for the weeks four and five weeks ahead.
// While it runs the scheduled sync (every 30 s) is paused, so it cannot
// replace what a test put into the database; tests sync on demand.
import { createClient } from "@supabase/supabase-js";
import { FakeGoogle, scheduleTabRows } from "../support/fake-google";
import { newInvite, psql, readOtpFromMailpit } from "./helpers";

const FUNCTIONS = "http://127.0.0.1:54321/functions/v1";

export const TAB_P1 = "P1 - 2 from WINDOW";
export const TAB_P2 = "P2 - 2 from the DOOR";
/** The tab of machines 3 and 4 (most tests use these). */
export const TAB = TAB_P2;
const tabOf = (machine: number) => (machine <= 2 ? TAB_P1 : TAB_P2);

export type FakeSheet = {
  google: FakeGoogle;
  monday: string;
  day: (offset: number) => string;
  /** A1 of a cell: E for Monday's first machine of a tab (1 or 3), F for its second (2 or 4), … */
  cell: (offset: number, machine: 1 | 2 | 3 | 4, hour: number) => string;
  stop: () => Promise<void>;
};

export async function startFakeSheet(): Promise<FakeSheet> {
  const publicKey = process.env.GOOGLE_TEST_PUBLIC_KEY;
  if (!publicKey) throw new Error("Run `npm run setup:google-test` and restart Supabase first.");
  const key = await crypto.subtle.importKey(
    "spki",
    Buffer.from(publicKey, "base64"),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const monday = psql("select (date_trunc('week', current_date) + interval '28 days')::date");
  const sheetId = psql("select substring(sheet_url from '/d/([A-Za-z0-9_-]+)') from settings");
  const google = new FakeGoogle(
    sheetId,
    [
      { title: TAB_P1, sheetId: 1, rows: scheduleTabRows(monday, [1, 2]) },
      { title: TAB_P2, sheetId: 2, rows: scheduleTabRows(monday, [3, 4]) },
    ],
    key,
    process.env.GOOGLE_TEST_CLIENT_EMAIL!,
  );
  await google.start(4556);
  const syncWasActive = psql("select active from cron.job where jobname = 'sync-sheet'") === "t";
  psql("select cron.alter_job((select jobid from cron.job where jobname = 'sync-sheet'), active => false)");

  const saved = psql("select row_to_json(s)::text from settings s");
  psql(`update settings set bookings_mode = 'on', booking_cancel_deadline_minutes = null, booking_reminder_minutes = 30,
        quiet_hours_start = '00:00', quiet_hours_end = '00:00',
        weekly_washes_per_person = 3`);
  // Leftovers of earlier runs: the test weeks start empty.
  psql(`delete from schedule_slots where slot_date between '${monday}' and '${monday}'::date + 13`);
  psql(`delete from schedule_columns where slot_date between '${monday}' and '${monday}'::date + 13`);
  psql(`update bookings set status = 'failed', ended_at = now(), detail = 'e2e cleanup'
         where status in ('pending', 'active')
           and (slot_date between '${monday}' and '${monday}'::date + 13 or machine = 9)`);
  // What the sync would store for the test weeks.
  psql(`insert into schedule_columns (slot_date, machine, first_hour, last_hour, sheet_tab)
        select '${monday}'::date + d, m, 6, 23, case when m <= 2 then '${TAB_P1}' else '${TAB_P2}' end
          from generate_series(0, 13) d, unnest(array[1, 2, 3, 4]) m
        on conflict (slot_date, machine) do nothing`);

  return {
    google,
    monday,
    day: (offset) => psql(`select ('${monday}'::date + ${offset})::text`),
    cell: (offset, machine, hour) =>
      `'${tabOf(machine)}'!${String.fromCharCode(69 + offset * 2 + (machine % 2 === 0 ? 1 : 0))}${7 + hour - 6}`,
    stop: async () => {
      await google.stop();
      psql(`select cron.alter_job((select jobid from cron.job where jobname = 'sync-sheet'), active => ${syncWasActive})`);
      const s = JSON.parse(saved);
      psql(`update settings set bookings_mode = '${s.bookings_mode}',
            booking_cancel_deadline_minutes = ${s.booking_cancel_deadline_minutes ?? "null"},
            booking_reminder_minutes = ${s.booking_reminder_minutes ?? "null"},
            quiet_hours_start = '${s.quiet_hours_start}', quiet_hours_end = '${s.quiet_hours_end}',
            weekly_washes_per_person = ${s.weekly_washes_per_person ?? "null"}`);
    },
  };
}

/** A phone in `room`, joined with a group link through the API (no browser needed). */
export async function residentToken(room: string) {
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false },
  });
  const { data, error } = await client.auth.signInAnonymously({ options: { data: { invite: newInvite(), room } } });
  if (error || !data.session) throw error ?? new Error("no session");
  return { token: data.session.access_token, userId: data.user!.id };
}

/** An admin signed in with a code from Mailpit, through the API. */
export async function emailToken(email: string) {
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false },
  });
  const sentAfter = new Date(Date.now() - 2000);
  const { error } = await client.auth.signInWithOtp({ email });
  if (error) throw error;
  const { data, error: verifyError } = await client.auth.verifyOtp({
    email,
    token: await readOtpFromMailpit(email, sentAfter),
    type: "email",
  });
  if (verifyError || !data.session) throw verifyError ?? new Error("no session");
  return { token: data.session.access_token, userId: data.user!.id };
}

export async function callBookings(token: string, body: Record<string, unknown>) {
  const res = await fetch(`${FUNCTIONS}/bookings`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
