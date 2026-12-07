import { expect, test, type Page } from "@playwright/test";
import { startFakeSheet, type FakeSheet } from "./fake-sheet";
import { formError, freshRoom, psql, residentIn } from "./helpers";

// The booking screen (/zapisy) against the fake Google (see ./fake-sheet.ts):
// laundry plan → day → a cell of the hours x machines table → sheet from the bottom.

test.describe.configure({ mode: "serial" });

let sheet: FakeSheet;
test.beforeAll(async () => {
  sheet = await startFakeSheet();
});
test.afterAll(() => sheet?.stop());

/** Headless Chromium reports "denied"; pretend the browser has not asked yet. */
async function notAskedYet(page: Page) {
  await page.context().addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "default" });
  });
}

test("a resident books from the plan and the hour table, sees it on the home page and cancels", async ({ browser }) => {
  const room = await freshRoom();
  const { page } = await residentIn(browser, room);
  await page.goto("/");
  await page.getByRole("link", { name: "Zapisz się na pranie" }).click();
  await page.waitForURL(/\/zapisy$/);
  await expect(page.getByRole("heading", { name: "Zapisy na pranie" })).toBeVisible();
  await expect(page.getByRole("figure", { name: "Schemat pralni: okno po lewej, drzwi po prawej" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pralka 3, P2, przy drzwiach" })).toBeVisible();

  // "Obojętnie": all four machines are columns.
  const date = sheet.day(2);
  await page.getByTestId(`day-${date}`).click();
  await expect(page.getByTestId(`day-${date}`)).toContainText("18 h");
  for (const m of [1, 2, 3, 4]) await expect(page.getByTestId(`cell-14-${m}`)).toBeVisible();

  // P1 = machines 1 and 2 only.
  await expect(page.getByTestId("filter-P1")).toHaveAccessibleName("P1 (przy oknie)");
  await page.getByTestId("filter-P1").click();
  await expect(page.getByTestId("filter-P1")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("cell-14-1")).toBeVisible();
  await expect(page.getByTestId("cell-14-3")).toHaveCount(0);

  // P2 from the plan, then one tap on machine 3 at 14:00; the bar sticks to the bottom.
  await page.getByTestId("plan-group-P2").click();
  await expect(page.getByTestId("cell-14-1")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pralka 3, 14:00-15:00, wolne" })).toBeVisible();
  await expect(page.getByTestId("cell-14-3")).toHaveText(""); // free cells carry no word
  const cell = page.getByTestId("cell-14-3");
  const bookingSheet = page.getByRole("dialog", { name: "Zapisać się na pranie?" });

  // The same cell again (a tap on the dimmed page over it) unpicks it; focus returns to the cell.
  await cell.click();
  await expect(bookingSheet).toBeVisible();
  await expect(cell).toHaveAttribute("aria-pressed", "true");
  const box = (await cell.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(bookingSheet).toBeHidden();
  await expect(cell).toHaveAttribute("aria-pressed", "false");
  await expect(cell).toBeFocused();
  // "Anuluj" and Esc close it the same way.
  await cell.click();
  await bookingSheet.getByRole("button", { name: "Anuluj" }).click();
  await expect(bookingSheet).toBeHidden();
  await expect(cell).toHaveAttribute("aria-pressed", "false");
  await expect(cell).toBeFocused();
  await cell.click();
  await expect(bookingSheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bookingSheet).toBeHidden();
  await expect(cell).toBeFocused();

  // Booked from the sheet. Length with − / +: 1 h to start, never below 1 h.
  await cell.click();
  await expect(page.getByTestId("hours-value")).toHaveText("1 h");
  await expect(page.getByTestId("hours-minus")).toBeDisabled();
  await bookingSheet.getByRole("button", { name: "Więcej godzin" }).click();
  await expect(page.getByTestId("hours-value")).toHaveText("2 h");
  // The chosen machine and hours are marked in the table under the sheet.
  await expect(page.getByTestId("cell-15-3")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("quotas")).toContainText("zostało 3 z 3 prań");
  await expect(page.getByTestId("booking-summary")).toContainText(`Pokój ${room}, pralka 3,`);
  await expect(page.getByTestId("booking-summary")).toContainText("14:00-16:00");
  await bookingSheet.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expect(bookingSheet).toBeHidden();
  await expect(page.getByRole("status")).toContainText("Zapisano: pralka 3,");
  expect([sheet.google.cell(sheet.cell(2, 3, 14)), sheet.google.cell(sheet.cell(2, 3, 15))]).toEqual([room, room]);
  // Right under it: an alarm (Android) and the calendar for the booked block.
  const reminders = page.getByTestId("slot-reminders");
  await expect(reminders.getByRole("link", { name: "Ustaw budzik" })).toHaveAttribute(
    "href",
    /alarm\.HOUR=13;i\.android\.intent\.extra\.alarm\.MINUTES=50;/,
  );
  await expect(reminders.getByRole("link", { name: "Dodaj do kalendarza" })).toHaveAttribute(
    "href",
    /^https:\/\/calendar\.google\.com\/.*T130000Z(%2F|\/)\d{8}T150000Z/,
  );

  // The table always shows taken cells: the room's own are marked, the rest stays free.
  await expect(page.getByTestId("quotas")).toContainText("zostało 1 z 3 prań");
  await expect(page.getByTestId("cell-14-3")).toBeDisabled();
  await expect(page.getByTestId("cell-14-3")).toHaveAttribute("data-state", "mine");
  await expect(page.getByTestId("cell-14-3")).toContainText("Twój pokój");
  await expect(page.getByTestId("cell-14-4")).toBeEnabled();
  // Only machine 3 (from the plan): one column.
  await page.getByTestId("plan-machine-3").click();
  await expect(page.getByTestId("cell-14-4")).toHaveCount(0);
  await expect(page.getByTestId("cell-14-3")).toBeVisible();
  await expect(page.getByTestId("room-booking")).toHaveCount(1);

  await page.goto("/");
  await expect(page.getByTestId("next-booking")).toContainText("Najbliższy zapis: pralka 3,");
  // The booking is weeks ahead: "Nastawiam pranie" is there, outlined, and the card has the alarm.
  await expect(page.getByTestId("wash-link")).toHaveAttribute("data-primary", "false");
  await expect(page.getByTestId("slot-reminders").getByRole("link", { name: "Ustaw budzik" })).toBeVisible();

  await page.goto("/zapisy");
  await page.getByTestId("room-booking").getByRole("button", { name: "Wypisz" }).click();
  await page.getByRole("button", { name: "Tak, wypisz" }).click();
  await expect(page.getByTestId("room-booking")).toHaveCount(0);
  expect(sheet.google.cell(sheet.cell(2, 3, 14))).toBe("");
});

test("over the limit there is nothing more to book", async ({ browser }) => {
  const room = await freshRoom();
  const { page } = await residentIn(browser, room);
  await page.goto("/zapisy");
  await page.getByTestId(`day-${sheet.day(3)}`).click();
  await page.getByTestId("cell-8-4").click();
  await page.getByTestId("hours-plus").click();
  await page.getByTestId("hours-plus").click();
  // 3 h is the whole limit: no more.
  await expect(page.getByTestId("hours-value")).toHaveText("3 h");
  await expect(page.getByTestId("hours-plus")).toBeDisabled();
  await page.getByRole("dialog").getByRole("button", { name: "Zapisz", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Zapisano");
  await expect(page.getByTestId("quotas")).toContainText("zostało 0 z 3 prań");
  await page.getByTestId(`day-${sheet.day(4)}`).click();
  await page.getByTestId("cell-10-1").click();
  await expect(page.getByRole("dialog").getByText("Limit na ten tydzień jest wykorzystany.")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Zapisz", exact: true })).toBeDisabled();
});

test("after booking, and with a booking ahead, the app asks to turn on notifications", async ({ browser }) => {
  const room = await freshRoom();
  const { page } = await residentIn(browser, room);
  await notAskedYet(page);
  await page.goto("/zapisy");
  const card = page.getByTestId("notifications-card");
  await expect(page.getByRole("heading", { name: "Zapisy na pranie" })).toBeVisible();
  await expect(card).toHaveCount(0); // nothing before a booking

  await page.getByTestId(`day-${sheet.day(5)}`).click();
  await page.getByTestId("cell-9-2").click();
  await page.getByRole("dialog").getByRole("button", { name: "Zapisz", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Zapisano");
  await expect(card).toContainText(
    "Włącz powiadomienia, żeby dostać przypomnienie przed praniem, pytanie „Pranie już wywieszone?” i przypomnienia o zabraniu prania.",
  );
  await expect(card.getByRole("button", { name: "Włącz powiadomienia" })).toBeVisible();
  // "Nastawiam pranie" under the confirmation: a plain link, outlined for a slot days ahead.
  const wash = page.getByTestId("wash-link");
  await expect(wash).toHaveAttribute("href", "https://pralki.ds.pg.edu.pl/");
  await expect(wash).toHaveAttribute("data-primary", "false");
  // Days ahead: no machine yet, so no device number.
  await expect(page.getByTestId("wash-device")).toHaveCount(0);

  await page.goto("/");
  await expect(card).toContainText(/^Powiadomienia\s*Masz zapis: pralka 2, .+ 09:00-10:00\. Włącz powiadomienia, żeby dostać przypomnienie przed praniem\./);
  await card.getByRole("button", { name: "Nie teraz" }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("next-booking")).toBeVisible();
  await expect(card).toHaveCount(0);

  await page.goto("/zapisy");
  await page.getByTestId("room-booking").getByRole("button", { name: "Wypisz" }).click();
  await page.getByRole("button", { name: "Tak, wypisz" }).click();
  await expect(page.getByTestId("room-booking")).toHaveCount(0);
});

test("the booking screen in English", async ({ browser }) => {
  const room = await freshRoom();
  const { page } = await residentIn(browser, room);
  await notAskedYet(page);
  await page.context().addCookies([{ name: "lang", value: "en", url: "http://localhost:3000" }]);
  await page.goto("/zapisy");
  await expect(page.getByRole("heading", { name: "Laundry bookings" })).toBeVisible();
  await expect(page.getByTestId("filter-P1")).toHaveAccessibleName("P1 (window side)");
  await expect(page.getByTestId("filter-any")).toHaveText("✓Any");
  await expect(page.getByRole("button", { name: "Machine 1, P1, window side" })).toBeVisible();

  sheet.google.setCell(sheet.cell(1, 4, 20), "702b"); // taken by hand, not synced yet
  await page.getByTestId(`day-${sheet.day(1)}`).click();
  await expect(page.getByRole("heading", { name: /^Times: / })).toBeVisible();
  await page.getByRole("button", { name: "Machine 4, 20:00-21:00, free" }).click();
  const bookingSheet = page.getByRole("dialog", { name: "Book this laundry slot?" });
  await bookingSheet.getByRole("button", { name: "Book", exact: true }).click();
  // The error shows in the sheet, which stays open.
  await expect(formError(page)).toHaveText("Someone has just taken this time. Choose another one.");
  await expect(bookingSheet).toBeVisible();
  await bookingSheet.getByRole("button", { name: "Cancel" }).click();
  await page.getByTestId("cell-19-3").click();
  await expect(bookingSheet).not.toContainText("Someone has just taken");
  await bookingSheet.getByRole("button", { name: "Book", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Booked: machine 3,");
  await expect(page.getByTestId("quotas")).toContainText("2 of 3 washes left");
  await expect(page.getByTestId("cell-19-3")).toHaveAccessibleName("Machine 3, 19:00-20:00, Your room");
  await expect(page.getByTestId("notifications-card")).toContainText(
    "Turn on notifications to get a reminder before washing, the question “Is your laundry hung up?” and reminders to collect your laundry.",
  );
  await expect(page.getByRole("button", { name: "Not now" })).toBeVisible();
  await page.getByTestId("room-booking").getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Yes, cancel" }).click();
  await expect(page.getByTestId("room-booking")).toHaveCount(0);
});

test("taken hours show the room from the sheet, as the sheet has it", async ({ browser }) => {
  const room = await freshRoom();
  const { page } = await residentIn(browser, room);
  const day = sheet.day(3);
  // Straight into the synced schedule: a room, an unclear entry, a segment, an entry without a number.
  psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status, segment_rooms)
        values ('${day}', 20, 1, '212a', '212A', '212A', 'ok', '{}'),
               ('${day}', 20, 2, '103b1', '103B1', null, 'unknown', '{}'),
               ('${day}', 20, 3, '405', '405', null, 'segment', '{405A,405B}'),
               ('${day}', 20, 4, 'ss', 'SS', null, 'ignored', '{}')
        on conflict (slot_date, hour, machine) do update set raw_value = excluded.raw_value,
          normalized_value = excluded.normalized_value, room_code = excluded.room_code,
          status = excluded.status, segment_rooms = excluded.segment_rooms`);
  try {
    await page.goto("/zapisy");
    await page.getByTestId(`day-${day}`).click();
    await expect(page.getByTestId("cell-20-1")).toHaveText("212A");
    await expect(page.getByTestId("cell-20-1")).toHaveAccessibleName("Pralka 1, 20:00-21:00, zajęte przez 212A");
    await expect(page.getByTestId("cell-20-2")).toHaveText("103B1");
    await expect(page.getByTestId("cell-20-3")).toHaveText("405");
    await expect(page.getByTestId("cell-20-4")).toHaveText("zajęte");
    await expect(page.getByTestId("cell-20-4")).toHaveAccessibleName("Pralka 4, 20:00-21:00, zajęte");
    // One line at 375 px, inside the cell.
    const fits = await page.getByTestId("cell-20-2").evaluate((el) => {
      const text = el.querySelector("[data-testid=cell-room]") as HTMLElement;
      return text.offsetHeight < 20 && text.getBoundingClientRect().right <= el.getBoundingClientRect().right;
    });
    expect(fits).toBe(true);
    await page.context().addCookies([{ name: "lang", value: "en", url: "http://localhost:3000" }]);
    await page.reload();
    await page.getByTestId(`day-${day}`).click();
    await expect(page.getByTestId("cell-20-1")).toHaveAccessibleName("Machine 1, 20:00-21:00, taken by 212A");
  } finally {
    psql(`delete from schedule_slots where slot_date = '${day}' and hour = 20 and machine in (1, 2, 3, 4)`);
  }
});

test("the room's entries made by hand in the sheet show like bookings, marked and without Wypisz", async ({ browser }) => {
  const room = await freshRoom();
  const { page, userId } = await residentIn(browser, room);
  const day = sheet.day(2);
  // By hand: machine 1 at 9 and 10. Booked in the app (so also in the sheet): machine 2 at 12.
  psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
        values ('${day}', 9, 1, '${room}', '${room}', '${room}', 'ok'), ('${day}', 10, 1, '${room}', '${room}', '${room}', 'ok'),
               ('${day}', 12, 2, '${room}', '${room}', '${room}', 'ok')
        on conflict (slot_date, hour, machine) do update set room_code = excluded.room_code, status = 'ok',
          raw_value = excluded.raw_value, normalized_value = excluded.normalized_value`);
  psql(`insert into bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at)
        values ('${room}', '${day}', 12, 1, 2, 'active', '${userId}', now())`);

  await page.goto("/");
  await expect(page.getByTestId("next-booking")).toContainText("pralka 1,");
  await expect(page.getByTestId("next-booking")).toContainText("09:00-11:00 (z arkusza)");

  await page.goto("/zapisy");
  const entry = page.getByTestId("room-sheet-entry");
  await expect(entry).toHaveCount(1); // the app's own booking is not shown twice
  await expect(entry).toContainText("pralka 1,");
  await expect(entry).toContainText("09:00-11:00");
  await expect(entry).toContainText("z arkusza");
  await expect(entry).toContainText("Ten wpis zmienisz w arkuszu.");
  await expect(entry.getByRole("button")).toHaveCount(0);
  await expect(page.getByTestId("room-booking")).toHaveCount(1);
  await expect(page.getByTestId("room-booking")).toContainText("12:00-13:00");
  // In the table it is the room's own hour.
  await page.getByTestId(`day-${day}`).click();
  await expect(page.getByTestId("cell-9-1")).toHaveAttribute("data-state", "mine");
  psql(`delete from schedule_slots where slot_date = '${day}' and room_code = '${room}'`);
});

test("the next booking disappears when its last hour ends, without reloading", async ({ browser }) => {
  const room = await freshRoom();
  const { page, userId } = await residentIn(browser, room);
  // A booking of this hour (machine 9, written straight into the database).
  psql(`insert into bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at)
        select '${room}', (now() at time zone 'Europe/Warsaw')::date,
               extract(hour from now() at time zone 'Europe/Warsaw')::int, 1, 9, 'active', '${userId}', now()`);
  await page.clock.install();
  await page.goto("/");
  await expect(page.getByTestId("next-booking")).toBeVisible();
  await page.clock.fastForward("01:00:00");
  await expect(page.getByTestId("next-booking")).toHaveCount(0);
  psql(`update bookings set status = 'failed', ended_at = now(), detail = 'e2e cleanup'
         where room_code = '${room}' and machine = 9`);
});
