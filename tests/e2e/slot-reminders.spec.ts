import { devices, expect, test } from "@playwright/test";
import { freshRoom, joinRoom, psql } from "./helpers";

// "Ustaw budzik" and "Dodaj do kalendarza" on the home page, for the block the
// next booking belongs to. The default project is a Pixel 7 (Android).

/** Bookings on for everyone, a fresh room with a booking of two hours in a row in three days. */
async function withBooking(body: (room: string, day: string) => Promise<void>) {
  const mode = psql("select bookings_mode from settings");
  psql("update settings set bookings_mode = 'on'");
  const room = await freshRoom();
  const day = psql("select (current_date + 3)::text");
  try {
    await body(room, day);
  } finally {
    psql(`update bookings set status = 'failed', ended_at = now() where room_code = '${room}'`);
    psql(`update settings set bookings_mode = '${mode}'`);
  }
}

function book(room: string, userId: string, day: string) {
  // Machine 9 at 14:00 and 15:00, made after the person joined the room.
  psql(`delete from schedule_slots where slot_date = '${day}' and machine = 9 and hour in (14, 15)`);
  psql(`update bookings set status = 'failed', ended_at = now()
         where slot_date = '${day}' and machine = 9 and status in ('pending', 'active')`);
  psql(`insert into bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at)
        values ('${room}', '${day}', 14, 2, 9, 'active', '${userId}', now())`);
}

test("on Android: an alarm 10 minutes before and the event in Google Calendar", async ({ page }) => {
  await withBooking(async (room, day) => {
    book(room, await joinRoom(page, room), day);
    await page.goto("/");
    const reminders = page.getByTestId("slot-reminders");
    const alarm = reminders.getByRole("link", { name: "Ustaw budzik" });
    await expect(alarm).toBeVisible();
    const href = (await alarm.getAttribute("href"))!;
    expect(href).toContain("action=android.intent.action.SET_ALARM");
    expect(href).toContain("i.android.intent.extra.alarm.HOUR=13;i.android.intent.extra.alarm.MINUTES=50");
    expect(href).toContain(`S.android.intent.extra.alarm.MESSAGE=${encodeURIComponent("Pranie, pralka 9")}`);
    expect(href).toContain("S.browser_fallback_url=https%3A%2F%2Fcalendar.google.com");
    const calendar = reminders.getByRole("link", { name: "Dodaj do kalendarza" });
    const url = new URL((await calendar.getAttribute("href"))!);
    expect(url.host).toBe("calendar.google.com");
    expect(url.searchParams.get("text")).toBe("Pranie, pralka 9");
    expect(url.searchParams.get("ctz")).toBe("Europe/Warsaw");
  });
});

test("on the iPhone: no alarm, and a calendar file with the block's hours", async ({ browser }) => {
  await withBooking(async (room, day) => {
    const iphone = devices["iPhone 13"];
    const context = await browser.newContext({
      ...test.info().project.use,
      userAgent: iphone.userAgent,
      viewport: iphone.viewport,
      deviceScaleFactor: iphone.deviceScaleFactor,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    book(room, await joinRoom(page, room), day);
    await page.goto("/");
    const reminders = page.getByTestId("slot-reminders");
    await expect(reminders.getByRole("link", { name: "Dodaj do kalendarza" })).toBeVisible();
    await expect(reminders.getByRole("link", { name: "Ustaw budzik" })).toHaveCount(0);

    const href = (await reminders.getByRole("link", { name: "Dodaj do kalendarza" }).getAttribute("href"))!;
    expect(href).toBe(`/kalendarz?d=${day}&od=14&do=16&p=9`);
    const res = await page.request.get(href);
    expect(res.headers()["content-type"]).toBe("text/calendar; charset=utf-8");
    const ics = await res.text();
    const stamp = day.replace(/-/g, "");
    expect(ics).toContain(`DTSTART;TZID=Europe/Warsaw:${stamp}T140000\r\n`);
    expect(ics).toContain(`DTEND;TZID=Europe/Warsaw:${stamp}T160000\r\n`);
    expect(ics).toContain(`UID:${room}-${day}-14@pralnia-ds3`);
    expect(ics).toContain("SUMMARY:Pranie\\, pralka 9");
    expect(ics).toContain("TRIGGER:-PT15M");
    expect(ics).toContain("TRIGGER;RELATED=END:PT0M");
    // Nonsense in the address: refused, nothing made.
    expect((await page.request.get("/kalendarz?d=2026-13-99&od=16&do=14&p=x")).status()).toBe(400);
    await context.close();
  });
});
