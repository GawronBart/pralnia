// The fake Google sheet for trying bookings by hand locally (`npm run dev:sheet`).
//
// Locally Supabase talks to a fake Google (npm run setup:google-test), which the
// e2e tests start only while they run; without it the sync fails and a booking
// ends with "Nie udało się połączyć z grafikiem". This keeps it running with an
// empty schedule for this week and the next two, and syncs right away.
// Stop it (Ctrl+C) before `npm run test:e2e`: the tests start their own on the same port.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { FakeGoogle, scheduleTabRows } from "../tests/support/fake-google.ts";

const PORT = 4556;
const TAB_P1 = "P1 - 2 from WINDOW";
const TAB_P2 = "P2 - 2 from the DOOR";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const publicKey = process.env.GOOGLE_TEST_PUBLIC_KEY;
if (!publicKey) throw new Error("Run `npm run setup:google-test` and restart Supabase first.");

const psql = (sql: string) =>
  execFileSync("docker", ["exec", "supabase_db_pralnia", "psql", "-U", "postgres", "-At", "-c", sql], {
    encoding: "utf8",
  }).trim();

const monday = psql("select date_trunc('week', (now() at time zone 'Europe/Warsaw')::date)::date::text");
const sheetId = psql("select substring(sheet_url from '/d/([A-Za-z0-9_-]+)') from settings");
if (!sheetId) throw new Error("Paste a sheet link in /admin/ustawienia first (the seed sets one).");

const key = await crypto.subtle.importKey(
  "spki",
  Buffer.from(publicKey, "base64"),
  { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
  false,
  ["verify"],
);
const google = new FakeGoogle(
  sheetId,
  [
    { title: TAB_P1, sheetId: 1, rows: scheduleTabRows(monday, [1, 2], 3) },
    { title: TAB_P2, sheetId: 2, rows: scheduleTabRows(monday, [3, 4], 3) },
  ],
  key,
  process.env.GOOGLE_TEST_CLIENT_EMAIL!,
);
await google.start(PORT);

// Weeks left over from the e2e tests (a month ahead) go: the sync fills in these three.
psql(`delete from schedule_slots where slot_date >= '${monday}';
      delete from schedule_columns where slot_date >= '${monday}';
      select cron.alter_job((select jobid from cron.job where jobname = 'sync-sheet'), active => true)`);
const res = await fetch("http://127.0.0.1:54321/functions/v1/sync-sheet", {
  method: "POST",
  // The local secret pg_cron sends (seed.sql, npm run setup:cron).
  headers: { "Content-Type": "application/json", "x-cron-secret": "local-cron-secret-for-dev-only" },
  body: JSON.stringify({ force: true }),
});
console.log(`Udawany arkusz działa na porcie ${PORT}: tydzień od ${monday} i dwa kolejne.`);
console.log(`Synchronizacja: ${res.status} ${await res.text()}`);
console.log("Ctrl+C kończy. Przed testami e2e zatrzymaj ten skrypt.");
