import { expect, test, type Page } from "@playwright/test";
import { formError, freshRoom, joinRoom, login, psql } from "./helpers";

// /admin/zaproszenia: a link for up to 730 days or with no end date (a printed
// QR code), and that such a link works until it is turned off.

const TEST_ADMIN = "s000001@student.pg.edu.pl";

const days = (page: Page) => page.getByLabel("Ważny (dni)");
const noExpiry = (page: Page) => page.getByLabel("Nie wygasa");

/** Sends the form and returns the new link's token. */
async function createLink(page: Page): Promise<string> {
  const before = psql("select count(*) from invites");
  await page.getByRole("button", { name: "Utwórz link" }).click();
  await expect(page.getByText("Link utworzony. Skopiuj go z listy niżej.")).toBeVisible();
  await expect.poll(() => psql("select count(*) from invites")).toBe(String(Number(before) + 1));
  return psql("select token from invites order by created_at desc limit 1");
}

const row = (page: Page, token: string) => page.getByTestId("invite").filter({ hasText: token });

test("a link that does not expire: no date on the list, works until turned off", async ({ page, browser }) => {
  const room = await freshRoom();
  await login(page, TEST_ADMIN);
  await page.goto("/admin/zaproszenia");
  await noExpiry(page).check();
  await expect(days(page)).toBeDisabled();
  await noExpiry(page).uncheck();
  await expect(days(page)).toBeEnabled();
  await noExpiry(page).check();
  const token = await createLink(page);
  expect(psql(`select expires_at is null from invites where token = '${token}'`)).toBe("t");
  // The form starts over: the next link has an end date again.
  await expect(noExpiry(page)).not.toBeChecked();
  await expect(days(page)).toBeEnabled();
  await expect(days(page)).toHaveValue("7");

  await expect(row(page, token).getByTestId("invite-validity")).toContainText("Ważny bez terminu.");
  await expect(row(page, token).getByTestId("invite-state")).toHaveText("działa");

  const phone = await browser.newContext(test.info().project.use);
  const phonePage = await phone.newPage();
  await joinRoom(phonePage, room, token);
  await expect(phonePage.getByTestId("room-code")).toHaveText(room);
  await phone.close();

  await row(page, token).getByRole("button", { name: "Wyłącz" }).click();
  const old = page.getByTestId("old-invites");
  await expect(old.getByTestId("invite").filter({ hasText: token })).toHaveCount(1);
  await old.getByText(/^Pokaż starsze/).click();
  await expect(row(page, token).getByTestId("invite-state")).toHaveText("wyłączony");
  await expect(row(page, token).getByTestId("invite-validity")).toContainText("Ważny bez terminu.");

  const late = await browser.newContext(test.info().project.use);
  const latePage = await late.newPage();
  await latePage.goto(`/dolacz/${token}`);
  await expect(latePage.getByTestId("invite-invalid")).toBeVisible();
  await late.close();
});

test("730 days pass, 731 do not", async ({ page }) => {
  await login(page, TEST_ADMIN);
  await page.goto("/admin/zaproszenia");
  const before = psql("select count(*) from invites");
  // The browser stops 731 itself; without its check the server does.
  await days(page).fill("731");
  expect(await days(page).evaluate((input: HTMLInputElement) => input.validity.rangeOverflow)).toBe(true);
  await days(page).evaluate((input: HTMLInputElement) => input.form!.setAttribute("novalidate", ""));
  await page.getByRole("button", { name: "Utwórz link" }).click();
  await expect(formError(page)).toContainText("Link może być ważny od 1 do 730 dni.");
  expect(psql("select count(*) from invites")).toBe(before);

  await days(page).fill("730");
  const token = await createLink(page);
  expect(psql(`select expires_at = created_at + interval '730 days' from invites where token = '${token}'`)).toBe("t");
  await expect(row(page, token).getByTestId("invite-validity")).toContainText(/Ważny do \d/);
  psql(`update invites set disabled_at = now() where token = '${token}'`);
});
