import { expect, test, type Page } from "@playwright/test";
import { freshRoom, newInvite } from "./helpers";

// A phone that has never opened the app: no cookies, so no language either.
test.use({ storageState: { cookies: [], origins: [] } });

const BASE = "http://localhost:3000";

const IN_APP = {
  "Messenger on an iPhone":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/MessengerForiOS;FBAV/480.0.0.30.109;FBDV/iPhone14,5]",
  "Facebook on Android":
    "Mozilla/5.0 (Linux; Android 14; SM-S911B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0.0.30.109;]",
  Instagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 350.0.0.0",
};

async function chooseLanguage(page: Page, name = "Polski") {
  await expect(page.getByRole("heading", { name: "Wybierz język" })).toBeVisible();
  await page.getByRole("button", { name, exact: true }).click();
}

const roomChoice = (page: Page) => page.getByRole("heading", { name: "Podaj numer pokoju" });

for (const query of ["", "?fbclid=XYZ", "?fbclid=XYZ&utm_source=fb&mibextid=a%2Fb"]) {
  test(`the group link${query && ` with ${query}`}: language, then the room, always under the link's own address`, async ({ page }) => {
    const link = `/dolacz/${newInvite()}${query}`;
    await page.goto(link);
    // The address stays the link: copied from here, it works on another phone or in the icon app.
    await expect(page).toHaveURL(BASE + link);
    await chooseLanguage(page);
    await expect(roomChoice(page)).toBeVisible();
    await expect(page).toHaveURL(BASE + link);
    // Not asked again.
    await page.reload();
    await expect(roomChoice(page)).toBeVisible();
  });
}

test("from the group link to the home page of the room, in English", async ({ page }) => {
  const room = await freshRoom();
  await page.goto(`/dolacz/${newInvite()}?fbclid=XYZ`);
  await chooseLanguage(page, "English");
  await expect(page.getByTestId("room-info")).toBeVisible();
  await page.getByLabel("Search for a room").fill(room);
  await page.getByRole("radio", { name: room, exact: true }).check({ force: true });
  await page.getByRole("button", { name: `Join room ${room}` }).click();
  await expect(page).toHaveURL(`${BASE}/`);
  await expect(page.getByTestId("step-hang")).toContainText("Hang your laundry on the rack");
});

for (const [name, userAgent] of Object.entries(IN_APP)) {
  test(`the link opened in ${name}, through l.facebook.com`, async ({ browser }) => {
    const context = await browser.newContext({ ...test.info().project.use, storageState: undefined, userAgent });
    const page = await context.newPage();
    const link = `${BASE}/dolacz/${newInvite()}?fbclid=XYZ`;
    // Facebook's own redirect, without calling Facebook.
    await page.route("https://l.facebook.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(link)})</script>` }),
    );
    await page.goto(`https://l.facebook.com/l.php?u=${encodeURIComponent(link)}&h=AT0`);
    await chooseLanguage(page);
    await expect(roomChoice(page)).toBeVisible();
    await context.close();
  });
}

test("the title in the header does not lead away from the link before the phone has joined", async ({ page }) => {
  const link = `/dolacz/${newInvite()}`;
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Wybierz język" })).toBeVisible();
  await page.getByRole("banner").getByText("Pralnia DS3").click();
  await expect(page).toHaveURL(BASE + link);
  await chooseLanguage(page);
  await expect(roomChoice(page)).toBeVisible();
  await page.getByRole("banner").getByText("Pralnia DS3").click();
  await expect(roomChoice(page)).toBeVisible();
  await expect(page).toHaveURL(BASE + link);
});

test("a slightly broken address still opens the link", async ({ page }) => {
  const token = newInvite();
  for (const path of [`/Dolacz/${token}?fbclid=XYZ`, `/dolacz/${token}/?fbclid=XYZ`, `/dolacz%2F${token}?fbclid=XYZ`, `/dolacz/${token}).?fbclid=XYZ`]) {
    await page.context().clearCookies();
    await page.goto(path);
    await expect(page).toHaveURL(`${BASE}/dolacz/${token}?fbclid=XYZ`);
    await chooseLanguage(page);
    await expect(roomChoice(page)).toBeVisible();
  }
});

test("pasting the link on /witaj, however it was copied", async ({ page }) => {
  test.slow();
  const token = newInvite();
  const link = `${BASE}/dolacz/${token}`;
  await page.goto("/");
  await chooseLanguage(page);
  await expect(page).toHaveURL(`${BASE}/witaj`);
  for (const pasted of [
    link,
    `${link}?fbclid=XYZ`,
    `${link}/?fbclid=XYZ&utm_source=fb`,
    `  Zapisy na pralki: ${link}?fbclid=XYZ zapraszam!  `,
    `https://l.facebook.com/l.php?u=${encodeURIComponent(`${link}?fbclid=XYZ`)}&h=AT0`,
    // The address of the old language screen, still in people's clipboards.
    `${BASE}/jezyk?next=${encodeURIComponent(`/dolacz/${token}?fbclid=XYZ`)}`,
  ]) {
    await page.goto("/witaj");
    await page.getByLabel("Masz link? Wklej go tutaj").fill(pasted);
    await page.getByRole("button", { name: "Otwórz" }).click();
    await expect(roomChoice(page), pasted).toBeVisible();
    await expect(page).toHaveURL(link);
  }
});
