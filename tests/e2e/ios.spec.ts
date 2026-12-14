import { devices, expect, test, type Browser, type Page } from "@playwright/test";
import { freshRoom, joinRoom, newInvite } from "./helpers";

// Notifications on the iPhone: in a browser tab the way to the home screen
// instead of the button, in the app from the home screen the usual button.
// Chromium that says it is an iPhone; the real thing is checked by hand.

const SAFARI = devices["iPhone 13"].userAgent; // the iOS version is replaced below
const ios = (version: string) => SAFARI.replace(/OS \d+_\d+/, `OS ${version}`);

/** A phone with this browser that joined a fresh room; `standalone`: opened from the home screen. */
async function phone(browser: Browser, userAgent: string, { standalone = false, locale = "pl", touchPoints = 5 } = {}) {
  const context = await browser.newContext({
    ...test.info().project.use,
    userAgent,
    viewport: { width: 375, height: 800 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  await context.addInitScript(({ home, points }) => {
    Object.defineProperty(navigator, "maxTouchPoints", { get: () => points });
    Object.defineProperty(Notification, "permission", { get: () => "default" });
    if (home) Object.defineProperty(navigator, "standalone", { get: () => true });
  }, { home: standalone, points: touchPoints });
  const page = await context.newPage();
  const token = newInvite();
  await joinRoom(page, await freshRoom(), token);
  if (locale !== "pl") {
    await context.addCookies([{ name: "lang", value: locale, url: "http://localhost:3000" }]);
    await page.reload();
  }
  return { page, token, card: page.getByTestId("notifications-card") };
}

const turnOn = (page: Page) => page.getByRole("button", { name: /Włącz powiadomienia|Turn on notifications/ });

test("an iPhone in Safari: the way to the home screen instead of the button, and the link to copy", async ({ browser }) => {
  const { page, token, card } = await phone(browser, ios("17_5"));
  for (const path of ["/", "/profil"]) {
    await page.goto(path);
    await expect(card).toContainText(
      "Na iPhonie powiadomienia działają po dodaniu apki do ekranu początkowego: Udostępnij, potem Do ekranu początkowego. " +
        "Otwórz apkę z nowej ikony i włącz powiadomienia.",
    );
    await expect(card).toContainText(
      "Nowa ikona poprosi o link: wklej jeszcze raz link z grupy. Zapisy zrobione w Safari odwołasz tylko w Safari.",
    );
    await expect(card).not.toContainText("Najpierw otwórz tę stronę w Safari");
    await expect(turnOn(page)).toHaveCount(0);
  }
  // The link this phone joined with works for the new icon.
  await card.getByRole("button", { name: "Kopiuj link" }).click();
  await expect(card.getByRole("button", { name: "Skopiowano" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`http://localhost:3000/dolacz/${token}`);

  // A phone that joined before the link was kept: the text alone.
  await page.evaluate(() => localStorage.removeItem("pralnia:link-z-grupy"));
  await page.reload();
  await expect(card).toContainText("wklej jeszcze raz link z grupy");
  await expect(card.getByRole("button", { name: "Kopiuj link" })).toHaveCount(0);
  await page.context().close();
});

test("the app from the home screen: the usual button", async ({ browser }) => {
  const { page, card } = await phone(browser, ios("17_5"), { standalone: true });
  await expect(turnOn(page)).toBeVisible();
  await expect(card.getByTestId("ios-steps")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("pralnia:link-z-grupy"))).toBeNull();
  await page.context().close();
});

test("before iOS 16.4: only that notifications are not available, in a tab and from the icon", async ({ browser }) => {
  for (const standalone of [false, true]) {
    const { page, card } = await phone(browser, ios("16_3"), { standalone });
    await expect(card).toContainText(
      "Powiadomienia nie są dostępne na tym urządzeniu. Wymagają iOS 16.4 lub nowszego.",
    );
    await expect(card).not.toContainText("Udostępnij");
    await expect(turnOn(page)).toHaveCount(0);
    await page.context().close();
  }
});

test("inside Messenger: to Safari first", async ({ browser }) => {
  const inApp = ios("17_5").replace(/Version.*$/, "Mobile/15E148 [FBAN/MessengerForiOS;FBAV/460.0]");
  const { page, card } = await phone(browser, inApp);
  await expect(card).toContainText("Najpierw otwórz tę stronę w Safari.");
  await expect(turnOn(page)).toHaveCount(0);
  await page.context().close();
});

test("an iPad that says it is a Mac gets the steps, a Mac does not", async ({ browser }) => {
  const mac =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
  const ipad = await phone(browser, mac);
  await expect(ipad.card.getByTestId("ios-steps")).toBeVisible();
  await expect(turnOn(ipad.page)).toHaveCount(0);
  await ipad.page.context().close();

  const computer = await phone(browser, mac, { touchPoints: 0 });
  await expect(turnOn(computer.page)).toBeVisible();
  await expect(computer.card.getByTestId("ios-steps")).toHaveCount(0);
  await computer.page.context().close();
});

test("the iPhone steps in English", async ({ browser }) => {
  const { page, card } = await phone(browser, ios("17_5"), { locale: "en" });
  await expect(card).toContainText(
    "On iPhone, notifications work once the app is on your home screen: Share, then Add to Home Screen. " +
      "Open the app from the new icon and turn on notifications.",
  );
  await expect(card).toContainText("The new icon will ask for the link: paste the dorm group link again.");
  await expect(card.getByRole("button", { name: "Copy link" })).toBeVisible();
  await page.context().close();
});

test("another phone never sees the iPhone steps and keeps no link", async ({ browser }) => {
  const { page, card } = await phone(browser, devices["Pixel 7"].userAgent);
  await expect(turnOn(page)).toBeVisible();
  await expect(card.getByTestId("ios-steps")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("pralnia:link-z-grupy"))).toBeNull();
  await page.context().close();
});
