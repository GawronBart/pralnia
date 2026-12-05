import { expect, test, type Page } from "@playwright/test";
import { freshRoom, joinRoom, psql } from "../../tests/e2e/helpers";
import { startFakeSheet } from "../../tests/e2e/fake-sheet";

// The three screens of the look comparison (home, /suszarka, /zapisy) at 375 px,
// light and dark: `npm run gui:look` (LOOK_OUT=docs/wyglad/przed for the "before" set).
const OUT = process.env.LOOK_OUT ?? "docs/wyglad/po";

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() =>
    Object.defineProperty(Notification, "permission", { get: () => "default" }),
  );
});

/** Light and dark; `full` captures the whole page, otherwise what the phone shows. */
async function shots(page: Page, name: string, full = true) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Ładowanie", { exact: false })).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(2000);
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400); // let colour transitions finish
    await page.screenshot({ path: `${OUT}/${name}-${scheme === "light" ? "jasny" : "ciemny"}.png`, fullPage: full });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

test("home, rack and bookings in both themes", async ({ page, context }) => {
  test.setTimeout(300_000);
  await context.addCookies([{ name: "lang", value: "pl", url: "http://localhost:3000" }]);
  const sheet = await startFakeSheet(); // bookings on, restored when it stops
  try {
    const room = await freshRoom();
    await joinRoom(page, room);
    await page.waitForURL((url) => url.pathname === "/");
    await shots(page, "1-start-bez-prania");

    // Hung without a photo, an hour after the room's slot ended (counted from its end).
    psql(`delete from schedule_slots s using (select date_trunc('hour', now()) - interval '1 hour' as t) x
           where s.slot_date = (x.t at time zone 'Europe/Warsaw')::date
             and s.hour = extract(hour from x.t at time zone 'Europe/Warsaw') and s.machine = 9`);
    psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
          select (s at time zone 'Europe/Warsaw')::date, extract(hour from s at time zone 'Europe/Warsaw'), 9,
                 '${room}', '${room}', '${room}', 'ok'
            from (select date_trunc('hour', now()) - interval '1 hour' as s) x
          on conflict (slot_date, hour, machine) do update set room_code = excluded.room_code, status = 'ok'`);
    psql(`update profiles set room_joined_at = now() - interval '1 day' where room_code = '${room}'`);
    // The slot has ended: "Pranie już wywieszone?" on the home page.
    await page.goto("/");
    await expect(page.getByTestId("hang-prompt")).toBeVisible();
    await shots(page, "1c-start-pasek-po-praniu", false);
    await page.goto("/wywieszam");
    await shots(page, "1b-wywieszam");
    await page.getByRole("button", { name: "Wywieszam pranie" }).click();
    await page.waitForURL((url) => url.pathname === "/");
    await expect(page.getByTestId("active-session")).toHaveCount(1);
    await shots(page, "2-start-pranie-wisi");
    await page.getByTestId("active-session").getByRole("button", { name: "Pranie zabrane" }).click();
    await shots(page, "2b-zabrane-okno", false);
    await page.keyboard.press("Escape");

    await page.goto("/suszarka");
    await shots(page, "3-suszarka", false);

    // Every cell state on one day: free, taken (P1 and P2), the room's own hour, the chosen time.
    const day = sheet.day(2);
    psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
          values ('${day}', 9, 1, '702b', '702B', null, 'unknown'), ('${day}', 10, 1, '702b', '702B', null, 'unknown'),
                 ('${day}', 12, 2, '315a', '315A', null, 'unknown'), ('${day}', 16, 4, '411', '411', null, 'unknown'),
                 ('${day}', 11, 3, '${room}', '${room}', '${room}', 'ok')
          on conflict (slot_date, hour, machine) do nothing`);
    await page.goto("/zapisy");
    await page.getByTestId(`day-${day}`).click();
    await shots(page, "4-zapisy");
    await page.getByTestId("cell-14-3").click();
    await page.getByTestId("hours-plus").click();
    await shots(page, "5-zapisy-okno", false);

    // The prompt to turn on notifications after a booking and with a booking ahead.
    await page.getByRole("dialog").getByRole("button", { name: "Zapisz", exact: true }).click();
    await expect(page.getByTestId("notifications-card")).toBeVisible();
    await shots(page, "6-zapisy-po-zapisie");
    await page.goto("/");
    await expect(page.getByTestId("notifications-card")).toContainText("Masz zapis:");
    await shots(page, "7-start-z-zapisem", false);
    await page.goto("/zapisy");
    await page.getByTestId("room-booking").getByRole("button", { name: "Wypisz" }).click();
    await page.getByRole("button", { name: "Tak, wypisz" }).click();
    await expect(page.getByTestId("room-booking")).toHaveCount(0);
  } finally {
    psql("delete from schedule_slots where machine = 9 and status = 'ok' and raw_value ~ '^[0-9]+A$'");
    await sheet.stop();
  }
});
