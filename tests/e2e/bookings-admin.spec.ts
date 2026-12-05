import { expect, test } from "@playwright/test";
import { callBookings, residentToken, startFakeSheet, type FakeSheet } from "./fake-sheet";
import { formError, freshRoom, login, psql } from "./helpers";

// The admin side of bookings (Polish only): settings, the list, removing.

const TEST_ADMIN = "s000001@student.pg.edu.pl";

test.describe.configure({ mode: "serial" });

let sheet: FakeSheet;
test.beforeAll(async () => {
  sheet = await startFakeSheet();
});
test.afterAll(() => sheet?.stop());

test("admin sets up bookings in the settings", async ({ page }) => {
  await login(page, TEST_ADMIN);
  await page.goto("/admin/ustawienia");
  await page.getByLabel("Zapisy w aplikacji").selectOption("admins");
  await page.getByLabel("Wypis możliwy najpóźniej (h przed praniem)").fill("2");
  await page.getByLabel("Przypomnienie przed praniem (min)").fill("45");
  await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(page.getByRole("status")).toHaveText("Zapisano ustawienia.");
  expect(psql("select bookings_mode || ' ' || booking_cancel_deadline_minutes || ' ' || booking_reminder_minutes from settings")).toBe(
    "admins 120 45",
  );

  await page.getByLabel("Przypomnienie przed praniem (min)").fill("0");
  await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(formError(page)).toContainText("Przypomnienie przed praniem: od 1 do 1440 min");

  // Empty fields: cancelling until the start, no reminder.
  await page.getByLabel("Zapisy w aplikacji").selectOption("on");
  await page.getByLabel("Wypis możliwy najpóźniej (h przed praniem)").fill("");
  await page.getByLabel("Przypomnienie przed praniem (min)").fill("");
  await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(page.getByRole("status")).toHaveText("Zapisano ustawienia.");
  expect(psql("select bookings_mode || ' ' || coalesce(booking_cancel_deadline_minutes::text, '-') || ' ' || coalesce(booking_reminder_minutes::text, '-') from settings")).toBe(
    "on - -",
  );
});

test("admin sees the bookings and removes one; its cells are cleared", async ({ page }) => {
  const room = await freshRoom();
  const resident = await residentToken(room);
  const booked = await callBookings(resident.token, { action: "book", date: sheet.day(5), machine: 4, firstHour: 9, hours: 2 });
  expect(booked.body).toMatchObject({ ok: true });

  // Another booking changed by hand in the sheet twenty minutes later.
  const other = await callBookings(resident.token, { action: "book", date: sheet.day(6), machine: 3, firstHour: 12, hours: 1 });
  expect(other.body).toMatchObject({ ok: true });
  psql(`update bookings set confirmed_at = now() - interval '20 minutes' where id = '${other.body.bookingId}'`);
  psql(`update schedule_slots set raw_value = '999', normalized_value = '999', room_code = null, status = 'unknown'
         where slot_date = '${sheet.day(6)}' and machine = 3 and hour = 12`);
  psql("select reconcile_bookings(now())");

  await login(page, TEST_ADMIN);
  await page.goto("/admin");
  await expect(page.getByTestId("bookings-summary")).toContainText("zmienione ręcznie w arkuszu (7 dni):");
  await page.getByTestId("bookings-summary").getByRole("link", { name: "Zapisy", exact: true }).click();
  await page.waitForURL(/\/admin\/zapisy$/);

  await expect(page.getByTestId("booking-change").filter({ hasText: room })).toContainText("W arkuszu: 999");
  const row = page.getByTestId("admin-booking").filter({ hasText: room });
  await expect(row).toContainText("09:00-11:00");
  await expect(row).toContainText(`urządzenie nr ${psql(`select device_no from profiles where id = '${resident.userId}'`)}`);
  await row.getByRole("button", { name: "Usuń" }).click();
  await row.getByRole("button", { name: "Tak, usuń" }).click();
  await expect(page.getByTestId("admin-booking").filter({ hasText: room })).toHaveCount(0);
  expect([sheet.google.cell(sheet.cell(5, 4, 9)), sheet.google.cell(sheet.cell(5, 4, 10))]).toEqual(["", ""]);
  expect(psql(`select status from bookings where id = '${booked.body.bookingId}'`)).toBe("deleted");
});
