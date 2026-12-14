import { expect, test } from "@playwright/test";
import { callBookings as call, residentToken, startFakeSheet, type FakeSheet } from "./fake-sheet";
import { freshRoom, login, psql, residentIn } from "./helpers";

// The weekly limit is per person: a room A (1 person) may wash 3 times, a room B
// (2 people) 6 times. Entries made by hand in the sheet count too.

const TEST_ADMIN = "s000001@student.pg.edu.pl";

test.describe.configure({ mode: "serial" });

let sheet: FakeSheet;
test.beforeAll(async () => {
  sheet = await startFakeSheet();
});
test.afterAll(() => sheet?.stop());

const over = (left: number, limit: number) => ({
  ok: false,
  code: "db",
  message: expect.stringMatching(
    new RegExp(`^Zapis przekracza limit pokoju na tydzień od \\d\\d\\.\\d\\d: zostało ${left} z ${limit} prań\\.$`),
  ),
});

test("the sheet's entries count: room A stops at 3 washes, room B at 6; an admin changes it at once", async ({
  browser,
  page,
}) => {
  test.setTimeout(150_000);
  const [a, b] = [await freshRoom("A"), await freshRoom("B")];
  const monday = sheet.monday;
  // Typed into the sheet by hand: two washes of each room, then a real sync.
  for (const hour of [6, 7]) {
    sheet.google.setCell(sheet.cell(0, 1, hour), a.toLowerCase());
    sheet.google.setCell(sheet.cell(0, 2, hour), b.toLowerCase());
  }
  await login(page, TEST_ADMIN);
  await page.goto("/admin/grafik");
  // The button refuses a second sync within 25 s: clear recent runs right before clicking.
  psql("delete from sheet_sync_runs where started_at > now() - interval '1 minute'");
  await page.getByRole("button", { name: "Synchronizuj teraz" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Zsynchronizowano" })).toBeVisible({ timeout: 30_000 });
  expect(psql(`select count(*) from schedule_slots where room_code in ('${a}', '${b}') and status = 'ok'`)).toBe("4");

  // Room B: 4 more fit, the stepper stops there, then the week is used up.
  const residentB = await residentIn(browser, b);
  const pageB = residentB.page;
  await pageB.goto("/zapisy");
  await pageB.getByTestId(`day-${sheet.day(1)}`).click();
  const quotaB = pageB.getByTestId("quotas");
  await expect(quotaB).toContainText("Wykorzystane 2 z 6 prań w tygodniu od");
  await pageB.getByTestId("cell-8-3").click();
  for (let i = 0; i < 3; i++) await pageB.getByTestId("hours-plus").click();
  await expect(pageB.getByTestId("hours-value")).toHaveText("4 h");
  await expect(pageB.getByTestId("hours-plus")).toBeDisabled();
  await pageB.getByRole("dialog").getByRole("button", { name: "Zapisz", exact: true }).click();
  await expect(pageB.getByRole("status")).toContainText("Zapisano");
  await expect(quotaB).toContainText("Wykorzystane 6 z 6 prań w tygodniu od");
  await pageB.getByTestId("cell-20-3").click();
  await expect(pageB.getByRole("dialog").getByText("Limit na ten tydzień jest wykorzystany.")).toBeVisible();
  await expect(pageB.getByRole("dialog").getByRole("button", { name: "Zapisz", exact: true })).toBeDisabled();
  // The database refuses the 7th wash without the screen too.
  const phoneB = await residentToken(b);
  const seventh = await call(phoneB.token, { action: "book", date: sheet.day(2), machine: 4, firstHour: 8, hours: 1 });
  expect(seventh.body).toMatchObject(over(0, 6));

  // Room A: the 3rd wash fits, the 4th does not.
  const phoneA = await residentToken(a);
  const bookA = (hour: number) =>
    call(phoneA.token, { action: "book", date: sheet.day(3), machine: 1, firstHour: hour, hours: 1 });
  expect((await bookA(8)).body).toMatchObject({ ok: true });
  expect((await bookA(10)).body).toMatchObject(over(0, 3));
  const residentA = await residentIn(browser, a);
  await residentA.page.goto("/zapisy");
  await residentA.page.getByTestId(`day-${monday}`).click();
  await expect(residentA.page.getByTestId("quotas")).toContainText("Wykorzystane 3 z 3 prań w tygodniu od");

  // Two people in room A after all: the admin changes it in the panel, the limit follows at once.
  await page.goto("/admin/pokoje");
  const people = page.getByLabel(`Liczba osób w pokoju ${a}`, { exact: true });
  await expect(people).toHaveValue("1", { timeout: 20_000 });
  await people.selectOption("2");
  await expect(page.getByRole("status").filter({ hasText: "Zapisano" })).toBeVisible({ timeout: 20_000 });
  await expect(people).toHaveValue("2");
  expect(psql(`select seats from rooms where code = '${a}'`)).toBe("2");
  expect((await bookA(10)).body).toMatchObject({ ok: true });
  await residentA.page.reload();
  await residentA.page.getByTestId(`day-${monday}`).click();
  await expect(residentA.page.getByTestId("quotas")).toContainText("Wykorzystane 4 z 6 prań w tygodniu od");

  await residentA.page.context().close();
  await pageB.context().close();
});
