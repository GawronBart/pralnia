import { expect, test } from "@playwright/test";
import { freshRoom, joinRoom } from "./helpers";

// The app is internal to the dorm: no privacy rules and no consent screen any more.

test("there is no privacy policy, consent screen or consent checkbox", async ({ page }) => {
  // Not public: without the app on this phone it leads to the welcome page like any page.
  await page.goto("/prywatnosc");
  await expect(page).toHaveURL(/\/witaj$/);
  await expect(page.getByRole("link", { name: /prywatno/i })).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);

  // Joining with the group link goes straight to the home page.
  await joinRoom(page, await freshRoom());
  expect((await page.goto("/zgoda"))?.status()).toBe(404);
  expect((await page.goto("/prywatnosc"))?.status()).toBe(404);
});
