import { expect, test } from "@playwright/test";
import { deviceNo, formError, freshRoom, login, pickRoom, residentIn } from "./helpers";

const TEST_ADMIN = "s000001@student.pg.edu.pl";

test("a phone can change its room once per 24 h after the first change", async ({ browser }) => {
  const [first, second, third] = [await freshRoom(), await freshRoom(), await freshRoom()];
  const { page } = await residentIn(browser, first);

  await pickRoom(page, second);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("room-code")).toHaveText(second);

  await pickRoom(page, third);
  await expect(formError(page)).toContainText("raz na 24 h");
  await page.goto("/pokoj");
  await expect(page.getByRole("status").filter({ hasText: "Następna zmiana" })).toBeVisible();
  await page.goto("/");
  await expect(page.getByTestId("room-code")).toHaveText(second);
});

test("a phone that joins a room later sees the room's laundry too", async ({ browser }) => {
  const room = await freshRoom();
  const { page: owner } = await residentIn(browser, room);
  await owner.getByRole("link", { name: "Wywieszam pranie" }).click();
  await owner.getByRole("button", { name: "Wywieszam pranie" }).click();
  await expect(owner.getByTestId("active-session")).toHaveCount(1);

  // Another phone joins the same room afterwards: it sees the room's laundry (26.11).
  const { page: newcomer } = await residentIn(browser, room);
  await expect(newcomer.getByTestId("active-session")).toHaveCount(1);
  // The rack overview still lists the room (room and time only).
  await newcomer.goto("/suszarka");
  await expect(newcomer.getByText(room, { exact: true })).toBeVisible();
});

test("admin changes a phone's room without the limit and sees the history", async ({ browser }) => {
  const [first, second, third] = [await freshRoom(), await freshRoom(), await freshRoom()];
  const { page: resident, userId } = await residentIn(browser, first);
  const phone = `urządzenie nr ${deviceNo(userId)}`;
  await pickRoom(resident, second); // uses the resident's free change

  const adminContext = await browser.newContext({ ...test.info().project.use });
  const admin = await adminContext.newPage();
  await login(admin, TEST_ADMIN);
  await admin.goto("/admin/urzadzenia");
  await admin.getByLabel("Telefon (nr) albo e-mail").fill(phone);
  await admin.getByLabel("Nowy pokój").fill(third.toLowerCase());
  await admin.getByRole("button", { name: "Zmień pokój" }).click();
  await expect(admin.getByRole("status")).toContainText(`pokój ${third}`);

  const history = admin.getByTestId("room-change").filter({ hasText: new RegExp(`^${phone} `) });
  await expect(history.filter({ hasText: `z ${second} na ${third}` })).toContainText("zmiana przez admina");
  await expect(history.filter({ hasText: `z ${first} na ${second}` })).toContainText("zmiana z własnego telefonu");
  await expect(history.filter({ hasText: `z - na ${first}` })).toContainText("pierwszy wybór");

  await resident.goto("/");
  await expect(resident.getByTestId("room-code")).toHaveText(third);
});
