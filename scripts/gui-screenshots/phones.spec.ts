import { devices, expect, test, type Page } from "@playwright/test";
import { freshRoom, joinRoom, login, newInvite, psql } from "../../tests/e2e/helpers";

// Phones joining with the group link, the admin's phones and links, a booking
// from another phone and the next booking with the alarm, at 375 px in both
// themes: `npx playwright test --config scripts/gui-screenshots/playwright.config.ts phones`.
const OUT = process.env.LOOK_OUT ?? "docs/wyglad/po";

// An Android phone, so "Ustaw budzik" shows.
test.use({ userAgent: devices["Pixel 7"].userAgent });

test.beforeEach(async ({ context }) => {
  await context.addCookies([{ name: "lang", value: "pl", url: "http://localhost:3000" }]);
  await context.addInitScript(() =>
    Object.defineProperty(Notification, "permission", { get: () => "default" }),
  );
});

async function shots(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Ładowanie", { exact: false })).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(1500);
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${name}-${scheme === "light" ? "jasny" : "ciemny"}.png`, fullPage: true });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

test("welcome, the room window and the phone's profile", async ({ page }) => {
  await page.goto("/witaj");
  await shots(page, "8-witaj");

  const token = newInvite();
  await page.goto(`/dolacz/${token}`);
  await page.getByLabel("Szukaj pokoju").fill("21");
  await page.getByRole("radio", { name: "212A", exact: true }).check({ force: true });
  await shots(page, "9-dolacz-pokoj");
  await page.goto("/dolacz/AAAAAAAAAAAAAAAAAAAAAA");
  await shots(page, "9b-dolacz-niewazny");

  await joinRoom(page, await freshRoom(), token);
  await page.goto("/profil");
  await shots(page, "12-profil-telefon");
});

test("the admin's phones and links", async ({ page }) => {
  await login(page, "s000001@student.pg.edu.pl");
  psql("insert into invites (max_uses, uses) values (5, 2)");
  await page.goto("/admin/urzadzenia");
  await shots(page, "10-admin-urzadzenia");
  await page.goto("/admin/zaproszenia");
  await shots(page, "10b-admin-zaproszenia");
});

test("the room's bookings from this and another phone, and the alarm", async ({ page, browser }) => {
  const mode = psql("select bookings_mode from settings");
  psql("update settings set bookings_mode = 'on'");
  const room = await freshRoom();
  const day = psql("select (current_date + 3)::text");
  try {
    const me = await joinRoom(page, room);
    const otherContext = await browser.newContext(test.info().project.use);
    await otherContext.addCookies([{ name: "lang", value: "pl", url: "http://localhost:3000" }]);
    const other = await joinRoom(await otherContext.newPage(), room);
    await otherContext.close();
    psql(`delete from schedule_slots where slot_date = '${day}' and machine in (3, 4) and hour in (14, 15, 18)`);
    psql(`update bookings set status = 'failed', ended_at = now()
           where slot_date = '${day}' and machine in (3, 4) and status in ('pending', 'active')`);
    psql(`insert into bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at) values
          ('${room}', '${day}', 14, 2, 3, 'active', '${me}', now()),
          ('${room}', '${day}', 18, 1, 4, 'active', '${other}', now())`);
    await page.goto("/");
    await expect(page.getByTestId("slot-reminders")).toBeVisible();
    await shots(page, "11-start-budzik-kalendarz");
    await page.goto("/zapisy");
    await expect(page.getByTestId("room-bookings")).toContainText("z innego telefonu");
    await page.getByTestId("room-bookings").scrollIntoViewIfNeeded();
    await shots(page, "13-zapisy-inny-telefon");
  } finally {
    psql(`update bookings set status = 'failed', ended_at = now() where room_code = '${room}'`);
    psql(`update settings set bookings_mode = '${mode}'`);
  }
});
