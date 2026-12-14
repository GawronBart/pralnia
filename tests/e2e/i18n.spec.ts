import { expect, test } from "@playwright/test";
import { freshRoom, indexOf, joinRoom } from "./helpers";

const TEST_ADMIN = "s000001@student.pg.edu.pl";

// A device that has never chosen a language.
test.use({ storageState: { cookies: [], origins: [] } });

test("the first visit asks for the language, then remembers it", async ({ page, context }) => {
  await page.goto("/login");
  await expect(page).toHaveURL(/\/jezyk\?next=%2Flogin$/);
  await expect(page.getByRole("heading")).toContainText("Wybierz język");
  await expect(page.getByRole("heading")).toContainText("Choose your language");

  await page.getByRole("button", { name: "English" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Admin login" })).toBeVisible();
  await expect(page.getByLabel("Student number")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send code" })).toBeEnabled();
  // Only admins log in; residents are pointed to the group link.
  await expect(page.getByRole("link", { name: "Residents do not log in: they open the link from the dorm group." })).toBeVisible();
  expect((await context.cookies()).find((c) => c.name === "lang")?.value).toBe("en");

  // Remembered: no language screen on the next visit.
  await page.goto("/login");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Admin login" })).toBeVisible();

  // The small switch on the login page.
  await page.getByTestId("language-switch").getByRole("button", { name: "Polski" }).click();
  await expect(page.getByRole("heading", { name: "Logowanie opiekunów" })).toBeVisible();
  await expect(page.getByLabel("Numer indeksu")).toBeVisible();
});

test("server messages come in the chosen language", async ({ page }) => {
  await page.goto("/jezyk?next=/login");
  await page.getByRole("button", { name: "English" }).click();
  // A resident's number gets no code.
  await page.getByLabel("Student number").fill("123456");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByText("Login is only for the drying room supervisors. Residents open the link from the dorm group.")).toBeVisible();
  await page.getByLabel("Student number").fill(indexOf(TEST_ADMIN));
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByText(`Code sent to ${TEST_ADMIN}. Check your spam folder too.`)).toBeVisible();
  await page.getByLabel("Code from email").fill("000000");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("The code is wrong or has expired. Send a new one.")).toBeVisible();
});

test("the language screen only goes back inside the app", async ({ page }) => {
  await page.goto("/jezyk?next=//evil.example/");
  await page.getByRole("button", { name: "Polski" }).click();
  await expect(page).toHaveURL(/localhost:3000\/witaj$/);
});

test("the profile has the language switch", async ({ page, context }) => {
  await context.addCookies([{ name: "lang", value: "pl", url: "http://localhost:3000" }]);
  await joinRoom(page, await freshRoom());
  await page.goto("/profil");
  const english = page.getByTestId("language-switch").getByRole("button", { name: "English" });
  await english.click();
  await expect(english).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/profil$/);
  expect((await context.cookies()).find((c) => c.name === "lang")?.value).toBe("en");
});

test("an invite link on a new device asks for the language first, then opens the invite", async ({ browser }) => {
  const context = await browser.newContext({ ...test.info().project.use, storageState: undefined });
  const page = await context.newPage();
  await page.goto("/dolacz/AAAAAAAAAAAAAAAAAAAAAA");
  await expect(page.getByRole("heading", { name: "Choose your language" })).toBeVisible();
  await page.getByRole("button", { name: "English" }).click();
  await expect(page).toHaveURL(/\/dolacz\/AAAAAAAAAAAAAAAAAAAAAA$/);
  await expect(page.getByTestId("invite-invalid")).toHaveText(
    "This link has expired or was turned off. Ask for a new one in the dorm group.",
  );
  await context.close();
});
