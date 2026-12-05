import { expect, test } from "@playwright/test";
import { freshRoom, psql, residentIn } from "./helpers";

// "Pranie już wywieszone?" on the home page after the room's slot ended (for
// someone who swiped the notification away). Settings are put back after each test.

/** The room entered in the sheet for the hour that ended an hour ago, on machine 9. */
function slotEndedAnHourAgo(room: string) {
  const slot = `select (s at time zone 'Europe/Warsaw')::date as d, extract(hour from s at time zone 'Europe/Warsaw')::int as h
                  from (select date_trunc('hour', now()) - interval '2 hours' as s) x`;
  psql(`delete from schedule_slots s using (${slot}) y where s.slot_date = y.d and s.hour = y.h and s.machine = 9`);
  psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
        select d, h, 9, '${room}', '${room}', '${room}', 'ok' from (${slot}) y`);
  return psql(`select lpad(((h + 1) % 24)::text, 2, '0') || ':00' from (${slot}) y`);
}

async function withSettings(body: () => Promise<void>) {
  const saved = psql("select coalesce(sheet_url, '') || '|' || bookings_mode from settings");
  const [sheetUrl, mode] = saved.split("|");
  // No sheet while the test runs, so the sync cannot remove the test slot.
  psql("update settings set sheet_url = null, bookings_mode = 'on'");
  try {
    await body();
  } finally {
    psql(`update settings set sheet_url = ${sheetUrl ? `'${sheetUrl}'` : "null"}, bookings_mode = '${mode}'`);
  }
}

test("after the room's slot the home page asks whether the laundry is hung, and one tap hangs it", async ({ browser }) => {
  const room = await freshRoom();
  await withSettings(async () => {
    const end = slotEndedAnHourAgo(room);
    try {
      const { page } = await residentIn(browser, room);
      const prompt = page.getByTestId("hang-prompt");
      await expect(prompt.getByRole("heading", { name: "Pranie już wywieszone?" })).toBeVisible();
      await expect(prompt).toContainText(`Pralka 9, termin skończył się o ${end}.`);
      // One "Wywieszam pranie" on the page: the bar's.
      await expect(page.getByRole("link", { name: "Wywieszam pranie" })).toHaveCount(0);
      await prompt.getByRole("button", { name: "Wywieszam pranie" }).click();
      await expect(page).toHaveURL(/\/\?wywieszone=1$/);
      await expect(page.getByTestId("active-session")).toHaveCount(1);
      await expect(prompt).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Wywieszam pranie" })).toHaveCount(1);
    } finally {
      psql(`delete from schedule_slots where machine = 9 and room_code = '${room}'`);
    }
  });
});

test("the bar in English, and none with bookings off", async ({ browser }) => {
  const room = await freshRoom();
  await withSettings(async () => {
    const end = slotEndedAnHourAgo(room);
    try {
      const { page } = await residentIn(browser, room);
      await page.context().addCookies([{ name: "lang", value: "en", url: "http://localhost:3000" }]);
      await page.goto("/");
      const prompt = page.getByTestId("hang-prompt");
      await expect(prompt.getByRole("heading", { name: "Is your laundry hung up?" })).toBeVisible();
      await expect(prompt).toContainText(`Machine 9, your slot ended at ${end}.`);
      await expect(prompt.getByRole("button", { name: "Hang up laundry" })).toBeVisible();

      psql("update settings set bookings_mode = 'off'");
      await page.reload();
      await expect(page.getByRole("link", { name: "Hang up laundry" })).toBeVisible();
      await expect(prompt).toHaveCount(0);
    } finally {
      psql(`delete from schedule_slots where machine = 9 and room_code = '${room}'`);
    }
  });
});
