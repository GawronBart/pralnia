import { expect, test, type Page } from "@playwright/test";
import { freshRoom, newInvite, psql } from "./helpers";

// The English version of the resident screens (tests/e2e/i18n.spec.ts covers
// choosing the language). The admin panel stays Polish.
test.use({ storageState: "tests/e2e/lang-en.json" });

async function chooseRoom(page: Page, room: string) {
  await page.goto("/pokoj");
  await page.getByLabel("Search for a room").fill(room);
  await page.getByRole("radio", { name: room, exact: true }).check({ force: true });
  await page.getByRole("button", { name: `Save room ${room}` }).click();
}

test("residents use the app in English, database messages included", async ({ page }) => {
  const [room, other] = [await freshRoom(), await freshRoom()];
  // The group link: the room window in English, with the note under the list.
  await page.goto(`/dolacz/${newInvite()}`);
  await expect(page.getByRole("heading", { name: "Enter your room number" })).toBeVisible();
  await expect(page.getByTestId("room-info")).toHaveText(
    "This room number will be shown in the schedule next to your bookings. Enter your own room.",
  );
  expect(await page.evaluate(() => document.documentElement.lang)).toBe("en");
  await page.getByLabel("Search for a room").fill(room);
  await page.getByRole("radio", { name: room, exact: true }).check({ force: true });
  await page.getByRole("button", { name: `Join room ${room}` }).click();
  await page.waitForURL((url) => url.pathname === "/");
  const userId = psql(`select id from profiles where room_code = '${room}' order by created_at desc limit 1`);
  expect(psql(`select locale from profiles where id = '${userId}'`)).toBe("en");
  await expect(page.getByText("Nothing is hanging.")).toBeVisible();

  await page.getByRole("link", { name: "Hang up laundry" }).click();
  await expect(page.getByRole("button", { name: "Add a photo" })).toHaveCount(0);
  await page.getByRole("button", { name: "Hang up laundry" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByTestId("active-session")).toContainText("since");

  await page.getByRole("button", { name: "Laundry collected" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm.getByText("Laundry collected?")).toBeVisible();
  await expect(confirm.getByTestId("photo-input")).toHaveCount(0);
  await confirm.getByRole("button", { name: "Yes, collected" }).click();
  await expect(page.getByTestId("active-session")).toHaveCount(0);
  await expect(page.getByText(/^Laundry collected \d/)).toBeVisible();

  // A report blocks "Undo"; the Polish database message comes back in English.
  await page.goto("/suszarka");
  const entry = page.getByTestId("collected-session").filter({ hasText: room });
  await entry.getByRole("button", { name: "Laundry still hanging" }).click();
  await page.getByRole("button", { name: "Report to admin" }).click();
  await expect(entry).toContainText("reported");
  await page.goto("/");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("This entry has an open report; the drying room supervisor will decide")).toBeVisible();

  // The first change after joining is free, the next one waits 24 h.
  await chooseRoom(page, other);
  await page.waitForURL((url) => url.pathname === "/");
  await chooseRoom(page, room);
  await expect(page.getByText(/^The room was changed recently\./)).toBeVisible();
  await expect(page.getByText(/^The room can be changed once every 24 h\. Next change: \d/)).toBeVisible();

  // Disconnecting the phone takes the English confirmation word.
  await page.goto("/profil");
  const remove = page.getByRole("button", { name: "Disconnect phone" });
  await expect(remove).toBeDisabled();
  await page.getByLabel("Type DISCONNECT to confirm").fill("disconnect");
  await remove.click();
  await expect(page.getByText("This phone has been disconnected and its photos deleted.")).toBeVisible();
  expect(psql(`select count(*) from profiles where id = '${userId}'`)).toBe("0");
});

test("the manifest describes the app in the chosen language; its name stays", async ({ request }) => {
  const en = await (await request.get("/manifest.webmanifest")).json();
  expect(en).toMatchObject({ name: "Pralnia DS3", lang: "en" });
  expect(en.description).toContain("Gdańsk Tech");
  const pl = await (await request.get("/manifest.webmanifest", { headers: { Cookie: "lang=pl" } })).json();
  expect(pl).toMatchObject({ name: "Pralnia DS3", lang: "pl" });
});
