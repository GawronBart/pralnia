import { expect, test, type Page } from "@playwright/test";
import { freshRoom, joinRoom, login, newInvite, psql } from "../../tests/e2e/helpers";
import { startFakeSheet } from "../../tests/e2e/fake-sheet";

// Default: docs/gui-po (English screens in docs/gui-po/en); GUI_OUT=docs/gui-przed
// reproduces the "before" set; GUI_DARK=1 adds a dark-theme shot of every screen.
const OUT = process.env.GUI_OUT ?? "docs/gui-po";
const TEST_ADMIN = "s000001@student.pg.edu.pl";

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ context }) => {
  // Headless Chromium reports notifications as blocked; show the usual "not asked yet" state.
  await context.addInitScript(() =>
    Object.defineProperty(Notification, "permission", { get: () => "default" }),
  );
});

/** `full`: the whole page; false for an open dialog, which sits in the middle of the screen. */
async function shot(page: Page, name: string, full = true) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Ładowanie", { exact: false })).toHaveCount(0, { timeout: 15_000 });
  // Streamed parts (Suspense) can arrive after the network goes quiet.
  await page.waitForTimeout(2500);
  // Hide the Next.js dev badge, it is not part of the app.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full });
  // GUI_DARK=1: the same screen in the dark theme next to it.
  if (process.env.GUI_DARK) {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForTimeout(400); // let colour transitions finish
    await page.screenshot({ path: `${OUT}/${name}-ciemny.png`, fullPage: full });
    await page.emulateMedia({ colorScheme: "light" });
  }
}

test("resident screens", async ({ page }) => {
  // A new phone opens the group link: the language comes first.
  const token = newInvite();
  await page.goto(`/dolacz/${token}`);
  await page.waitForURL(/\/jezyk/);
  await shot(page, "00-jezyk");
  await page.getByRole("button", { name: "Polski" }).click();
  await page.waitForURL(/\/dolacz\//);
  await shot(page, "04-wybor-pokoju");

  const room = await freshRoom();
  await joinRoom(page, room, token);
  await shot(page, "05-start-bez-prania");

  await page.getByRole("link", { name: "Wywieszam pranie" }).click();
  await page.waitForURL(/\/wywieszam$/);
  await shot(page, "06-wywieszam");
  await page.getByRole("button", { name: "Wywieszam pranie" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByTestId("active-session")).toHaveCount(1);
  await shot(page, "08-start-pranie-wisi");
  await page.getByRole("button", { name: "Pranie zabrane" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  await shot(page, "09a-potwierdzenie-zabrania", false);
  await confirm.getByRole("button", { name: "Tak, zabrane" }).click();
  await expect(page.getByTestId("active-session")).toHaveCount(0);
  await shot(page, "09b-zabrane-cofnij");

  await page.goto("/suszarka");
  await shot(page, "10-suszarka");
  await page
    .getByTestId("collected-session")
    .filter({ hasText: room })
    .getByRole("button", { name: "Pranie dalej wisi" })
    .click();
  await shot(page, "11-suszarka-zgloszenie");

  await page.goto("/profil");
  await shot(page, "12-profil");
});

test("resident screens in English", async ({ page, context }) => {
  await context.addCookies([{ name: "lang", value: "en", url: "http://localhost:3000" }]);
  const room = await freshRoom();

  await page.goto("/witaj");
  await shot(page, "en/01-welcome");
  await page.goto(`/dolacz/${newInvite()}`);
  await shot(page, "en/04-room");
  await page.getByLabel("Search for a room").fill(room);
  await page.getByRole("radio", { name: room, exact: true }).check({ force: true });
  await page.getByRole("button", { name: `Join room ${room}` }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await shot(page, "en/05-home-empty");

  await page.getByRole("link", { name: "Hang up laundry" }).click();
  await page.waitForURL(/\/wywieszam$/);
  await shot(page, "en/06-hang");
  await page.getByRole("button", { name: "Hang up laundry" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByTestId("active-session")).toHaveCount(1);
  await shot(page, "en/08-home-hanging");
  await page.getByRole("button", { name: "Laundry collected" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  await shot(page, "en/09a-confirm-collect", false);
  await confirm.getByRole("button", { name: "Yes, collected" }).click();
  await expect(page.getByTestId("active-session")).toHaveCount(0);
  await shot(page, "en/09b-collected-undo");

  await page.goto("/suszarka");
  await shot(page, "en/10-rack");
  await page
    .getByTestId("collected-session")
    .filter({ hasText: room })
    .getByRole("button", { name: "Laundry still hanging" })
    .click();
  await shot(page, "en/11-rack-report");

  await page.goto("/profil");
  await shot(page, "en/12-profile");
});

test("admin screens", async ({ page, context }) => {
  await context.addCookies([{ name: "lang", value: "pl", url: "http://localhost:3000" }]);
  await login(page, TEST_ADMIN);
  for (const [path, name] of [
    ["/admin", "20-admin-przeglad"],
    ["/admin/grafik", "21-admin-grafik"],
    ["/admin/pokoje", "22-admin-pokoje"],
    ["/admin/uzytkownicy", "23-admin-uzytkownicy"],
    ["/admin/dostep", "24-admin-dostep"],
    ["/admin/ustawienia", "25-admin-ustawienia"],
    ["/admin/zapisy", "26-admin-zapisy"],
  ]) {
    await page.goto(path);
    await shot(page, name);
  }
});

test("booking screens (both languages)", async ({ browser }) => {
  test.setTimeout(420_000);
  const sheet = await startFakeSheet();
  try {
    for (const [lang, dir, labels] of [
      ["pl", "", { book: "Zapisz", hour: 14, mine: 11 }],
      ["en", "en/", { book: "Book", hour: 17, mine: 13 }],
    ] as const) {
      const room = await freshRoom();
      const context = await browser.newContext(test.info().project.use);
      await context.addCookies([{ name: "lang", value: "pl", url: "http://localhost:3000" }]);
      await context.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "default" }));
      const page = await context.newPage();
      await joinRoom(page, room);
      await context.addCookies([{ name: "lang", value: lang, url: "http://localhost:3000" }]);
      // Every state on the shown day: taken by others (P1 and P2) and the room's own hour.
      const shown = sheet.day(2);
      psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
            values ('${shown}', 9, 1, '702b', '702B', null, 'unknown'), ('${shown}', 10, 1, '702b', '702B', null, 'unknown'),
                   ('${shown}', 12, 2, '315a', '315A', null, 'unknown'), ('${shown}', 16, 4, '411', '411', null, 'unknown'),
                   ('${shown}', ${labels.mine}, 3, '${room}', '${room}', '${room}', 'ok')
            on conflict (slot_date, hour, machine) do nothing`);
      await page.goto("/zapisy");
      await page.getByTestId(`day-${sheet.day(2)}`).click();
      await shot(page, `${dir}30-zapisy`);
      await page.getByTestId("plan-group-P2").click();
      await shot(page, `${dir}31-zapisy-p2`);
      await page.getByTestId(`cell-${labels.hour}-3`).click();
      await page.getByTestId("hours-plus").click();
      // What the phone shows: the sheet over the table, the chosen hours lit up above it.
      await shot(page, `${dir}32-zapisy-okno`, false);
      // The same screen in the dark theme (GUI_DARK shoots it anyway).
      if (!process.env.GUI_DARK) {
        await page.emulateMedia({ colorScheme: "dark" });
        await page.waitForTimeout(400);
        await shot(page, `${dir}32-zapisy-okno-ciemny`, false);
        await page.emulateMedia({ colorScheme: "light" });
      }
      await page.getByRole("dialog").getByRole("button", { name: labels.book, exact: true }).click();
      await expect(page.getByRole("status")).toBeVisible();
      await shot(page, `${dir}33-zapisy-zapisane`);
      await page.goto("/");
      await shot(page, `${dir}34-start-z-zapisem`);
      await context.close();
    }
  } finally {
    await sheet.stop();
  }
});
