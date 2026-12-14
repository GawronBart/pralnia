import { expect, test, type Page } from "@playwright/test";
import { freshRoom, psql, residentIn } from "./helpers";

// The home page as numbered steps: only the one needed now is highlighted.
// Settings are put back after each test.

const STEPS = ["book", "pay", "hang", "collect"] as const;
type Step = (typeof STEPS)[number];

async function withBookings(body: () => Promise<void>) {
  const columns = "sheet_url, bookings_mode, wash_url, hang_grace_minutes";
  const saved = psql(`select row_to_json(x)::text from (select ${columns} from settings) x`);
  // No sheet while the test runs, so the sync cannot remove the test slots.
  psql("update settings set sheet_url = null, bookings_mode = 'on', hang_grace_minutes = 180");
  try {
    await body();
  } finally {
    psql(`update settings s set (${columns}) = (select ${columns}
            from json_populate_record(null::settings, '${saved.replace(/'/g, "''")}'::json))`);
  }
}

/** The room entered in the sheet for the hour `offset` hours from this one, on machine 9 (no such machine in use). */
function slot(room: string, offset: number, machine = 9) {
  const hour = `select (s at time zone 'Europe/Warsaw')::date as d, extract(hour from s at time zone 'Europe/Warsaw')::int as h
                  from (select date_trunc('hour', now()) + interval '${offset} hours' as s) x`;
  psql(`delete from schedule_slots s using (${hour}) y where s.slot_date = y.d and s.hour = y.h and s.machine = ${machine}`);
  psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
        select d, h, ${machine}, '${room}', '${room}', '${room}', 'ok' from (${hour}) y`);
}

const clearSlots = (room: string) => psql(`delete from schedule_slots where room_code = '${room}'`);

/** Only `step` (or none) is highlighted, and it has the only filled button of the page. */
async function expectCurrent(page: Page, step: Step | null, button?: string) {
  await expect(page.locator("[data-current=true]")).toHaveCount(step ? 1 : 0);
  for (const name of STEPS) {
    const item = page.getByTestId(`step-${name}`);
    if (name === step) {
      await expect(item).toHaveAttribute("data-current", "true");
      await expect(item).toHaveAttribute("aria-current", "step");
    } else if (await item.count()) {
      await expect(item).toHaveAttribute("data-current", "false");
      await expect(item).not.toHaveAttribute("aria-current");
    }
  }
  const filled = page.locator("main .btn-primary:visible");
  await expect(filled).toHaveCount(step ? 1 : 0);
  if (step) {
    await expect(page.getByTestId(`step-${step}`).locator(".btn-primary:visible")).toContainText(button!);
  }
  // The payment card opens for its step only.
  await expect(page.getByTestId("wash-card")).toHaveJSProperty("open", step === "pay");
}

const numbers = (page: Page) => page.getByTestId("step-no").allTextContents();

test("without a booking: step 1, the others are quiet links that work", async ({ browser }) => {
  await withBookings(async () => {
    const { page } = await residentIn(browser, await freshRoom());
    await expectCurrent(page, "book", "Wybierz termin");
    expect(await numbers(page)).toEqual(["1", "2", "3"]);
    await expect(page.getByTestId("step-book")).toContainText("Zapisz się na pralkę");
    await expect(page.getByTestId("step-book")).toContainText("Wybierz dzień, godzinę i pralkę.");
    await expect(page.getByTestId("step-pay")).toContainText("Zapłać i uruchom pralkę");
    await expect(page.getByTestId("step-hang")).toContainText("Powieś pranie na suszarce");
    // Nothing hangs: no step 4; the room's laundry and the whole rack stay.
    await expect(page.getByTestId("step-collect")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Pranie pokoju na suszarce" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Cała suszarka" })).toBeVisible();

    // Quiet steps still work.
    await page.getByTestId("wash-card").locator("summary").click();
    await expect(page.getByTestId("wash-link")).toBeVisible();
    await expect(page.getByTestId("wash-link")).toHaveClass(/btn-secondary/);
    await page.getByTestId("step-hang").getByRole("link").click();
    await expect(page).toHaveURL(/\/wywieszam$/);
    await expect(page.getByRole("heading", { name: "Powieś pranie na suszarce" })).toBeVisible();
    await page.goto("/");
    await page.getByRole("link", { name: "Wybierz termin" }).click();
    await expect(page).toHaveURL(/\/zapisy$/);
  });
});

test("during the slot: step 2 with the machine and its number", async ({ browser }) => {
  const room = await freshRoom();
  await withBookings(async () => {
    slot(room, 0, 2);
    try {
      const { page } = await residentIn(browser, room);
      await expectCurrent(page, "pay", "Przejdź do płatności");
      await expect(page.getByTestId("wash-device")).toContainText("Pralka 2, kod urządzenia:");
      await expect(page.getByTestId("step-book").getByTestId("next-booking")).toContainText("pralka 2");
      await expect(page.getByTestId("step-book").getByRole("link", { name: "Dodaj do kalendarza" })).toBeVisible();
    } finally {
      clearSlots(room);
    }
  });
});

test("after the slot: step 3 until the laundry hangs, then step 4, then step 1 again", async ({ browser }) => {
  const room = await freshRoom();
  await withBookings(async () => {
    slot(room, -1);
    try {
      const { page } = await residentIn(browser, room);
      await expectCurrent(page, "hang", "Wywieszam pranie");
      await expect(page.getByTestId("step-hang").getByTestId("hang-prompt")).toContainText("Pranie już wywieszone?");
      await page.getByRole("button", { name: "Wywieszam pranie" }).click();

      await expectCurrent(page, "collect", "Pranie zabrane");
      expect(await numbers(page)).toEqual(["1", "2", "3", "4"]);
      await expect(page.getByTestId("step-collect")).toContainText("Kliknij, gdy zabierzesz pranie z suszarki.");
      await page.getByRole("button", { name: "Pranie zabrane" }).click();
      await page.getByRole("button", { name: "Tak, zabrane" }).click();
      await expect(page.getByTestId("step-collect")).toHaveCount(0);
      await expectCurrent(page, "book", "Wybierz termin");
    } finally {
      clearSlots(room);
    }
  });
});

test("an open page moves by itself: nothing, then step 2 before the slot, then step 3 after it", async ({ browser }) => {
  const room = await freshRoom();
  await withBookings(async () => {
    slot(room, 1);
    try {
      const { page } = await residentIn(browser, room);
      const startsAt = Number(psql("select (extract(epoch from date_trunc('hour', now()) + interval '1 hour') * 1000)::bigint"));
      await page.clock.install({ time: startsAt - 16 * 60_000 });
      await page.goto("/");
      // The browser's clock takes over from the server's right after loading.
      await page.clock.runFor(1000);
      await expectCurrent(page, null);
      await expect(page.getByTestId("next-booking")).toContainText("pralka 9");
      await page.clock.fastForward("02:00");
      await expectCurrent(page, "pay", "Przejdź do płatności");
      await page.clock.fastForward("01:15:00");
      await expectCurrent(page, "hang", "Wywieszam pranie");
    } finally {
      clearSlots(room);
    }
  });
});

test("older laundry on the rack during the slot: step 2 is highlighted, step 4 still works", async ({ browser }) => {
  const room = await freshRoom();
  await withBookings(async () => {
    const { page } = await residentIn(browser, room);
    await page.goto("/wywieszam");
    await page.getByRole("button", { name: "Wywieszam pranie" }).click();
    await expectCurrent(page, "collect", "Pranie zabrane");
    psql(`update drying_sessions set started_at = now() - interval '20 hours' where room_code = '${room}'`);
    slot(room, 0);
    try {
      await page.goto("/");
      await expectCurrent(page, "pay", "Przejdź do płatności");
      await expect(page.getByRole("button", { name: "Pranie zabrane" })).toHaveClass(/btn-secondary/);
    } finally {
      clearSlots(room);
    }
  });
});

test("with bookings off or no payment site the steps keep counting from 1; English", async ({ browser }) => {
  await withBookings(async () => {
    const { page } = await residentIn(browser, await freshRoom());
    psql("update settings set wash_url = null");
    await page.goto("/");
    await expect(page.getByTestId("step-pay")).toHaveCount(0);
    expect(await numbers(page)).toEqual(["1", "2"]);
    psql("update settings set bookings_mode = 'off', wash_url = 'https://pralki.ds.pg.edu.pl/'");
    await page.goto("/");
    await expect(page.getByTestId("step-book")).toHaveCount(0);
    await expectCurrent(page, null);
    expect(await numbers(page)).toEqual(["1", "2"]);

    psql("update settings set bookings_mode = 'on'");
    await page.context().addCookies([{ name: "lang", value: "en", url: "http://localhost:3000" }]);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/");
    await expectCurrent(page, "book", "Choose a slot");
    await expect(page.getByRole("heading", { level: 2 })).toContainText([
      "Book a washing machine",
      "Pay and start the machine",
      "Hang your laundry on the rack",
      "Your room's laundry on the rack",
    ]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
});
