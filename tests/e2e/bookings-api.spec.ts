import { expect, test } from "@playwright/test";
import { callBookings as call, emailToken, residentToken, startFakeSheet, TAB, type FakeSheet } from "./fake-sheet";
import { freshRoom, mailsTo, psql, runReminders, waitForMail } from "./helpers";

// The "bookings" Edge Function against the fake Google (see ./fake-sheet.ts).

const FUNCTIONS = "http://127.0.0.1:54321/functions/v1";
const TEST_ADMIN = "s000001@student.pg.edu.pl";

test.describe.configure({ mode: "serial" });

let sheet: FakeSheet;
let google: FakeSheet["google"];
let day: FakeSheet["day"];
let cell: FakeSheet["cell"];

test.beforeAll(async () => {
  sheet = await startFakeSheet();
  ({ google, day, cell } = sheet);
});
test.afterAll(() => sheet?.stop());

test("only signed-in people can call it", async () => {
  const res = await fetch(`${FUNCTIONS}/bookings`, { method: "POST", body: "{}" });
  expect(res.status).toBe(401);
});

test("a phone books hours, the room appears in the sheet, only that phone cancels", async () => {
  const room = await freshRoom();
  const a = await residentToken(room);
  const b = await residentToken(room); // another phone of the room
  const booked = await call(a.token, { action: "book", date: day(1), machine: 3, firstHour: 14, hours: 2 });
  expect(booked.body).toMatchObject({ ok: true });
  expect([google.cell(cell(1, 3, 14)), google.cell(cell(1, 3, 15)), google.cell(cell(1, 3, 16))]).toEqual([room, room, ""]);
  expect(psql(`select status || ' ' || sheet_tab from bookings where id = '${booked.body.bookingId}'`)).toBe(`active ${TAB}`);
  expect(psql(`select count(*) from schedule_slots where slot_date = '${day(1)}' and machine = 3 and room_code = '${room}'`)).toBe("2");

  // Someone else wants an overlapping hour: refused by the database.
  const other = await residentToken(await freshRoom());
  const clash = await call(other.token, { action: "book", date: day(1), machine: 3, firstHour: 15, hours: 1 });
  expect(clash.body).toEqual({ ok: false, code: "db", message: "Ten termin jest już zajęty", dbCode: "23505" });

  // Another phone of the same room cannot cancel it.
  const refused = await call(b.token, { action: "cancel", bookingId: booked.body.bookingId });
  expect(refused.body).toMatchObject({
    ok: false,
    code: "db",
    message: "Ten zapis może odwołać tylko telefon, z którego go zrobiono.",
  });

  // The phone that booked cancels; only the room's cells are cleared.
  const cancelled = await call(a.token, { action: "cancel", bookingId: booked.body.bookingId });
  expect(cancelled.body).toEqual({ ok: true, bookingId: booked.body.bookingId });
  expect([google.cell(cell(1, 3, 14)), google.cell(cell(1, 3, 15))]).toEqual(["", ""]);
  expect(psql(`select status from bookings where id = '${booked.body.bookingId}'`)).toBe("cancelled");
});

test("an entry typed into the sheet before the sync is respected", async () => {
  google.setCell(cell(2, 4, 10), "702b"); // typed by hand a minute ago, not synced yet
  const a = await residentToken(await freshRoom());
  const res = await call(a.token, { action: "book", date: day(2), machine: 4, firstHour: 9, hours: 2 });
  expect(res.body).toEqual({ ok: false, code: "taken" });
  expect([google.cell(cell(2, 4, 9)), google.cell(cell(2, 4, 10))]).toEqual(["", "702b"]);
  expect(psql(`select status from bookings where slot_date = '${day(2)}' and machine = 4 order by created_at desc limit 1`)).toBe("failed");
});

test("a booking changed in the sheet by hand ends, and the room and admins are told", async () => {
  const room = await freshRoom();
  const a = await residentToken(room);
  await residentToken(room); // another phone of the room
  const booked = await call(a.token, { action: "book", date: day(3), machine: 3, firstHour: 18, hours: 1 });
  expect(booked.body).toMatchObject({ ok: true });

  // Twenty minutes later the next sync sees another room there.
  psql(`update bookings set confirmed_at = now() - interval '20 minutes' where id = '${booked.body.bookingId}'`);
  psql(`update schedule_slots set raw_value = '999', normalized_value = '999', room_code = null, status = 'unknown'
         where slot_date = '${day(3)}' and machine = 3 and hour = 18`);
  expect(psql(`select reconcile_bookings(now())`)).toBe("1");
  expect(psql(`select status || ' | ' || detail from bookings where id = '${booked.body.bookingId}'`)).toBe(
    "conflict | W arkuszu: 999",
  );

  // The room's phones by push (none has it on here), admins by push or email.
  await runReminders();
  await waitForMail(TEST_ADMIN, "Konflikt zapisu z arkuszem");
  await runReminders();
  expect(psql(`select count(*) from notification_dispatches where kind = 'booking_changed' and booking_id = '${booked.body.bookingId}'`)).toBe("1");
});

test("an admin who lives in the room gets one message about its booking, not two", async () => {
  const room = await freshRoom();
  const before = psql(`select coalesce(room_code, '') from profiles where email = '${TEST_ADMIN}'`);
  const admin = await emailToken(TEST_ADMIN);
  psql(`update profiles set room_code = '${room}' where email = '${TEST_ADMIN}'`);
  try {
    const booked = await call(admin.token, { action: "book", date: day(3), machine: 4, firstHour: 20, hours: 1 });
    expect(booked.body).toMatchObject({ ok: true });
    psql(`update bookings set confirmed_at = now() - interval '20 minutes' where id = '${booked.body.bookingId}'`);
    psql(`delete from schedule_slots where slot_date = '${day(3)}' and machine = 4 and hour = 20`);
    expect(psql(`select reconcile_bookings(now())`)).toBe("1");

    // Only the admins' message (with the email), not the room's one as well.
    const roomCopies = (await mailsTo(TEST_ADMIN, "Zapis na pranie usunięty z arkusza")).length;
    await runReminders();
    await waitForMail(TEST_ADMIN, "Zapis usunięty z arkusza");
    expect(await mailsTo(TEST_ADMIN, "Zapis na pranie usunięty z arkusza")).toHaveLength(roomCopies);
  } finally {
    psql(`update profiles set room_code = ${before ? `'${before}'` : "null"} where email = '${TEST_ADMIN}'`);
  }
});

test("an admin removes another room's booking; the room is told", async () => {
  const room = await freshRoom();
  const a = await residentToken(room);
  const admin = await emailToken(TEST_ADMIN);
  const booked = await call(a.token, { action: "book", date: day(4), machine: 4, firstHour: 7, hours: 1 });
  expect(booked.body).toMatchObject({ ok: true });
  const removed = await call(admin.token, { action: "cancel", bookingId: booked.body.bookingId });
  expect(removed.body).toMatchObject({ ok: true });
  expect(google.cell(cell(4, 4, 7))).toBe("");
  expect(psql(`select status from bookings where id = '${booked.body.bookingId}'`)).toBe("deleted");
  await runReminders();
  // The room is told (by push: phones have no email).
  expect(psql(`select count(*) from notification_dispatches where kind = 'booking_changed' and booking_id = '${booked.body.bookingId}'`)).toBe("1");
});

test("shortly before a block the room is reminded once, by push", async () => {
  const room = await freshRoom();
  const a = await residentToken(room);
  await residentToken(room); // another phone of the room
  // A booking starting in about 20 minutes (written straight into the database) and,
  // right after it, an hour of the same room entered by hand on another machine: one block.
  const next = `select date_trunc('hour', (now() + interval '20 minutes') at time zone 'Europe/Warsaw') + interval '1 hour' as s`;
  psql(`insert into bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at)
        select '${room}', s::date, extract(hour from s)::int, 1, 9, 'active', '${a.userId}', now() from (${next}) x`);
  const twoHours = psql(`select extract(hour from s) < 23 from (${next}) x`) === "t";
  if (twoHours) {
    psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
          select s::date, extract(hour from s)::int + 1, 8, '${room}', '${room}', '${room}', 'ok' from (${next}) x
          on conflict (slot_date, hour, machine) do update set room_code = excluded.room_code, status = 'ok'`);
  }
  // Also during quiet hours (they chose that time); quiet hours around now.
  psql(`update settings set booking_reminder_minutes = 90,
        quiet_hours_start = ((now() at time zone 'Europe/Warsaw') - interval '1 hour')::time(0),
        quiet_hours_end = ((now() at time zone 'Europe/Warsaw') + interval '1 hour')::time(0)`);
  try {
    // Other local bookings starting soon may be reminded too: count this room's block.
    const first = await runReminders();
    expect(first.quiet).toBe(true);
    expect(first.blockReminders).toBeGreaterThanOrEqual(1);
    expect(await runReminders()).toMatchObject({ blockReminders: 0 }); // once per block
    expect(
      psql(`select count(*) from notification_dispatches where kind = 'block_before' and room_code = '${room}'`),
    ).toBe("1");
  } finally {
    psql(`update settings set booking_reminder_minutes = 30, quiet_hours_start = '00:00', quiet_hours_end = '00:00'`);
    psql(`update bookings set status = 'failed', ended_at = now(), detail = 'e2e cleanup' where room_code = '${room}'`);
    psql(`delete from schedule_slots where room_code = '${room}' and machine = 8`);
  }
});

test("an entry made by hand in the sheet: one push reminder for the room", async () => {
  const room = await freshRoom();
  await residentToken(room);
  // The room entered by hand, starting in about 20 minutes.
  psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
        select s::date, extract(hour from s)::int, 9, '${room}', '${room}', '${room}', 'ok'
          from (select date_trunc('hour', (now() + interval '20 minutes') at time zone 'Europe/Warsaw') +
                       interval '1 hour' as s) x
         where extract(hour from s) between 0 and 23
        on conflict (slot_date, hour, machine) do update set room_code = excluded.room_code, status = 'ok'`);
  psql(`update settings set booking_reminder_minutes = 90`);
  expect((await runReminders()).blockReminders).toBeGreaterThanOrEqual(1);
  expect(await runReminders()).toMatchObject({ blockReminders: 0 }); // once per block
  expect(
    psql(`select count(*) from notification_dispatches where kind = 'block_before' and room_code = '${room}'`),
  ).toBe("1");
  psql(`update settings set booking_reminder_minutes = 30`);
  psql(`delete from schedule_slots where room_code = '${room}' and machine = 9`);
});

test("after washing: the room is asked, repeats come later", async () => {
  const booked = await freshRoom();
  const byHand = await freshRoom();
  const author = await residentToken(booked);
  await residentToken(byHand);
  // Both slots (one hour, two hours ago) ended an hour ago; asked 60 minutes after the end.
  const slot = `select (s at time zone 'Europe/Warsaw')::date as d, extract(hour from s at time zone 'Europe/Warsaw')::int as h
                  from (select date_trunc('hour', now()) - interval '2 hours' as s) x`;
  psql(`insert into bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at)
        select '${booked}', d, h, 1, 9, 'active', '${author.userId}', now() - interval '3 hours' from (${slot}) y`);
  psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
        select d, h, 8, '${byHand}', '${byHand}', '${byHand}', 'ok' from (${slot}) y
        on conflict (slot_date, hour, machine) do update set room_code = excluded.room_code, status = 'ok'`);
  psql(`update settings set after_wash_minutes = 60`);
  try {
    expect((await runReminders()).afterWash).toBeGreaterThanOrEqual(2);
    // The next one only 10 minutes later.
    await runReminders();
    expect(
      psql(`select count(*) from notification_dispatches where kind = 'block_after' and room_code in ('${booked}', '${byHand}')`),
    ).toBe("2");
    // 10 minutes on (moved back in time): the second one, by push only.
    psql(`update notification_dispatches set created_at = created_at - interval '11 minutes'
           where kind = 'block_after' and room_code in ('${booked}', '${byHand}')`);
    psql(`update settings set after_wash_minutes = 49`);
    expect((await runReminders()).afterWash).toBeGreaterThanOrEqual(2);
    expect(
      psql(`select string_agg(seq::text, ',' order by seq) from notification_dispatches
             where kind = 'block_after' and room_code = '${booked}'`),
    ).toBe("0,1");
  } finally {
    psql(`update settings set after_wash_minutes = 0`);
    psql(`update bookings set status = 'failed', ended_at = now(), detail = 'e2e cleanup' where room_code = '${booked}'`);
    psql(`delete from schedule_slots where room_code = '${byHand}' and machine = 8`);
  }
});
