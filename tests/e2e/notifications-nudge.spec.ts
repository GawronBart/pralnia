import { expect, test, type Page } from "@playwright/test";
import { freshRoom, residentIn } from "./helpers";

// The prompt to turn on notifications (after hanging laundry; after booking in
// bookings-ui.spec.ts). Headless Chromium always reports "denied", so most tests
// pretend the browser has not asked yet.

const DAY = 86_400_000;

async function notAskedYet(page: Page) {
  await page.context().addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "default" });
  });
}

async function hiddenForDays(page: Page) {
  const until = await page.evaluate(() => Number(localStorage.getItem("pralnia:powiadomienia-ukryte-do")));
  return Math.round((until - Date.now()) / DAY);
}

test("after hanging laundry the home page asks to turn on notifications; Nie teraz hides it for 7 days", async ({
  browser,
}) => {
  const { page } = await residentIn(browser, await freshRoom());
  await notAskedYet(page);
  await page.goto("/wywieszam"); // a full load, so the init script applies
  await page.getByRole("button", { name: "Wywieszam pranie" }).click();
  await expect(page).toHaveURL(/\/\?wywieszone=1$/);

  const card = page.getByTestId("notifications-card");
  await expect(card).toContainText(
    "Pranie wywieszone. Włącz powiadomienia, żeby dostać przypomnienie o zabraniu prania.",
  );
  await expect(card.getByRole("button", { name: "Włącz powiadomienia" })).toBeVisible();

  await card.getByRole("button", { name: "Nie teraz" }).click();
  await expect(card).toHaveCount(0);
  expect(await hiddenForDays(page)).toBe(7);
  // Everywhere on this device, the plain strip included.
  await page.goto("/");
  await expect(page.getByTestId("active-session")).toHaveCount(1);
  await expect(card).toHaveCount(0);

  // Once the time is up, it is back.
  await page.evaluate(() => localStorage.setItem("pralnia:powiadomienia-ukryte-do", String(Date.now() - 1)));
  await page.reload();
  await expect(card.getByRole("button", { name: "Włącz powiadomienia" })).toBeVisible();
  await expect(card).not.toContainText("Pranie wywieszone");
});

test("blocked notifications: how to unblock them, and Nie teraz hides it for 30 days", async ({ browser }) => {
  const { page } = await residentIn(browser, await freshRoom());
  await page.goto("/?wywieszone=1");
  const card = page.getByTestId("notifications-card");
  await expect(card).toContainText("Zablokowane w przeglądarce.");
  await expect(card).toContainText("Odblokujesz je w ustawieniach strony");
  await expect(card).not.toContainText("Pranie wywieszone");
  await card.getByRole("button", { name: "Nie teraz" }).click();
  await expect(card).toHaveCount(0);
  expect(await hiddenForDays(page)).toBe(30);
});

test("the prompt in English", async ({ browser }) => {
  const { page } = await residentIn(browser, await freshRoom());
  await notAskedYet(page);
  await page.context().addCookies([{ name: "lang", value: "en", url: "http://localhost:3000" }]);
  await page.goto("/?wywieszone=1");
  const card = page.getByTestId("notifications-card");
  await expect(card).toContainText("Laundry hung up. Turn on notifications to get reminders to collect it.");
  await expect(card.getByRole("button", { name: "Turn on notifications" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Not now" })).toBeVisible();
});
