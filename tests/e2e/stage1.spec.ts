import { expect, expect as baseExpect, test, type Page } from "@playwright/test";
import { formError, indexOf, login, newInvite, psql } from "./helpers";

const TEST_ADMIN = "s000001@student.pg.edu.pl";

/** Residents must not see any way to the admin login: no link to it, no "Admin" anywhere. */
async function expectNoAdminLogin(page: Page) {
  await expect(page.locator('a[href*="/login"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: /admin/i })).toHaveCount(0);
}

test("a phone without the app is sent to the welcome page, without a link for admins", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/witaj$/);
  await expect(page.getByText("Do aplikacji wchodzi się przez link z grupy akademika.")).toBeVisible();
  await expectNoAdminLogin(page);
  // The page for a link that does not work.
  await page.goto("/dolacz/AAAAAAAAAAAAAAAAAAAAAA");
  await expect(page.getByTestId("invite-invalid")).toBeVisible();
  await expectNoAdminLogin(page);
});

test("admins open the login page by its address", async ({ page }) => {
  await page.goto("/login");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Logowanie opiekunów" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Wyślij kod" })).toBeVisible();
  await page.getByRole("link", { name: /Mieszkańcy nie logują się/ }).click();
  await expect(page).toHaveURL(/\/witaj$/);
});

test("only admins get a login code", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Numer indeksu").fill("123456");
  await page.getByRole("button", { name: "Wyślij kod" }).click();
  await expect(formError(page)).toHaveText(
    "Logowanie jest tylko dla opiekunów suszarni. Mieszkańcy wchodzą przez link z grupy akademika.",
  );
  await expect(page.getByLabel("Kod z maila")).toHaveCount(0);
});

test("the login field takes only the index number", async ({ page }) => {
  await page.goto("/login");
  const field = page.getByLabel("Numer indeksu");
  // Fixed "s" before and "@student.pg.edu.pl" after the field; a numeric keyboard on phones.
  await expect(page.getByTestId("email-suffix")).toHaveText("@student.pg.edu.pl");
  await expect(field).toHaveAttribute("inputmode", "numeric");

  // A pasted address or an s-number leaves just the digits.
  for (const [typed, digits] of [
    ["s123456@student.pg.edu.pl", "123456"],
    ["s654321", "654321"],
    ["ktos@gmail.com", ""],
  ]) {
    await field.fill(typed);
    await expect(field).toHaveValue(digits);
  }
});

test("the server still refuses an address without an index number", async ({ page }) => {
  await page.goto("/login");
  // Skip the browser's own "required" check to reach the server.
  await page.getByLabel("Numer indeksu").evaluate((el) => el.removeAttribute("required"));
  await page.getByRole("button", { name: "Wyślij kod" }).click();
  await expect(formError(page)).toContainText("Wpisz numer indeksu");
  await expect(page.getByLabel("Kod z maila")).toHaveCount(0);
});

test("a wrong code is rejected", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Numer indeksu").fill(indexOf(TEST_ADMIN));
  await page.getByRole("button", { name: "Wyślij kod" }).click();
  await expect(page.getByText(`Kod wysłany na ${TEST_ADMIN}`)).toBeVisible();
  await page.getByLabel("Kod z maila").fill("000000");
  await page.getByRole("button", { name: "Zaloguj" }).click();
  await expect(formError(page)).toContainText("nieprawidłowy");
});

test("a new phone joins with the group link, picks its room and cannot open the admin panel", async ({ page }) => {
  await page.goto(`/dolacz/${newInvite()}`);
  await expect(page.getByRole("heading", { name: "Podaj numer pokoju" })).toBeVisible();
  await expect(page.getByTestId("room-info")).toHaveText(
    "Ten numer pokoju będzie widoczny w grafiku przy Twoich zapisach. Wpisz swój pokój.",
  );
  await page.getByLabel("Szukaj pokoju").fill("215 a");
  await page.getByRole("radio", { name: "215A", exact: true }).check({ force: true });
  await page.getByRole("button", { name: "Dołącz do pokoju 215A" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("room-code")).toHaveText("215A");
  await expect(page.getByRole("link", { name: "Panel admina" })).toHaveCount(0);
  await expectNoAdminLogin(page);
  // The profile shows the phone's number, no email and no "Wyloguj" (a phone comes back only with the link).
  await page.goto("/profil");
  await expect(page.getByTestId("device-no")).toHaveText(/^nr \d+$/);
  await expectNoAdminLogin(page);
  await expect(page.getByRole("button", { name: "Wyloguj" })).toHaveCount(0);

  await page.goto("/suszarka");
  await expect(page.getByRole("heading", { name: "Suszarka" })).toBeVisible();
  await expectNoAdminLogin(page);

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/$/);
});

test("admin imports rooms with preview and toggles a room", async ({ page }) => {
  // Locally the room list grows with every e2e run (random test rooms): each save
  // re-renders hundreds of rooms, so the page answers slower than usual.
  test.setTimeout(90_000);
  const expect = baseExpect.configure({ timeout: 20_000 });
  await login(page, "s000001@student.pg.edu.pl");
  // The test admin has no room after a fresh `db reset`.
  if (new URL(page.url()).pathname === "/pokoj") {
    await page.getByText("101", { exact: true }).click();
    await page.getByRole("button", { name: /Zapisz pokój/ }).click();
    await expect(page).toHaveURL(/\/$/);
  }
  await page.getByRole("link", { name: "Panel admina" }).click();
  await page.getByRole("link", { name: "Pokoje" }).click();

  const base = 5000 + Math.floor(Math.random() * 4000);
  const textarea = page.getByLabel(/Wklej numery pokoi/);
  await textarea.fill(`${base}\n${base + 1} a.\n215A\nxyz`);
  await expect(page.getByText(`Zostaną dodane (2): ${base}, ${base + 1}A`)).toBeVisible();
  await expect(page.getByText("Już są na liście (1): 215A")).toBeVisible();
  await expect(page.getByText("Niepoprawne, pominięte (1): xyz")).toBeVisible();

  await page.getByRole("button", { name: "Zapisz (2)" }).click();
  await expect(page.getByRole("status")).toContainText("Dodano: 2");
  await expect(textarea).toHaveValue("");

  const row = page.getByRole("listitem").filter({ has: page.getByText(`${base + 1}A`, { exact: true }) });
  const bareRow = page.getByRole("listitem").filter({ has: page.getByText(String(base), { exact: true }) });
  // People in the room (for the limit), not phones: a bare number = 2, letter A = 1.
  await expect(page.getByLabel(`Liczba osób w pokoju ${base}`, { exact: true })).toHaveValue("2");
  await expect(page.getByLabel(`Liczba osób w pokoju ${base + 1}A`, { exact: true })).toHaveValue("1");
  await expect(bareRow.getByTestId("room-phones")).toHaveText("0 tel.");

  await row.getByRole("button", { name: "Wyłącz" }).click();
  await expect(row.getByText("nieaktywny")).toBeVisible();
});

test("admin settings validate and save", async ({ page }) => {
  await login(page, "s000001@student.pg.edu.pl");
  await page.goto("/admin/ustawienia");

  const limit = page.getByLabel("Limit prań na osobę tygodniowo");
  const before = await limit.inputValue();
  await limit.fill("60");
  await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(formError(page)).toContainText("od 1 do 50");

  await limit.fill("3");
  // Reminders to collect laundry: the first one's time, then the gaps in hours.
  await expect(page.getByLabel("Przypomnienie o godzinie")).toHaveValue("19:30");
  await expect(page.getByLabel("Doba zaczyna się o")).toHaveValue("06:00");
  const gaps = page.getByLabel("Kolejne przypomnienia po (h)");
  await expect(gaps).toHaveValue("12");
  await gaps.fill("12, 3");
  await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(formError(page)).toContainText("Kolejne przypomnienia: od 1 do 10 odstępów");
  await gaps.fill("12; 3; 10");
  await page.getByLabel("Wiadomość do adminów przy przypomnieniu nr").fill("3");
  await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(page.getByRole("status")).toContainText("Zapisano");
  expect(psql("select weekly_washes_per_person || ' ' || repeat_interval_minutes::text || ' ' || admin_escalation_reminder from settings"))
    .toBe("3 {720,180,600} 3");

  // Leave the settings as they were (other tests rely on the default limits).
  await gaps.fill("12");
  await limit.fill(before);
  await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(page.getByRole("status")).toContainText("Zapisano");
});
