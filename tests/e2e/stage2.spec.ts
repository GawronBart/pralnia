import { expect, test } from "@playwright/test";
import { adminClient, CRON_HEADERS, freshRoom, login, makeJpeg, psql, residentIn } from "./helpers";

const TEST_ADMIN = "s000001@student.pg.edu.pl";

test("hang, collect, report and reopen laundry; report photos stay private", async ({ browser }) => {
  const room = await freshRoom();
  const neighbourRoom = await freshRoom();

  // A resident hangs laundry: one tap, no photo.
  const { page: owner } = await residentIn(browser, room);
  await owner.getByRole("link", { name: "Wywieszam pranie" }).click();
  await expect(owner.getByTestId("photo-input")).toHaveCount(0);
  await owner.getByRole("button", { name: "Wywieszam pranie" }).click();

  await expect(owner).toHaveURL(/\/\?wywieszone=1$/);
  const session = owner.getByTestId("active-session");
  await expect(session).toHaveCount(1);
  await expect(session.getByTestId("elapsed")).toHaveText("0 min");
  await expect(session.getByRole("img")).toHaveCount(0);
  const sessionId = (await session.getAttribute("data-session-id"))!;
  // A fresh room has no schedule slots yet.
  expect(psql(`select coalesce(slot_id::text, 'none') from drying_sessions where id = '${sessionId}'`)).toBe("none");

  // Server time, not EXIF or the phone clock.
  const startedAt = psql(`select extract(epoch from now() - started_at)::int from drying_sessions where id = '${sessionId}'`);
  expect(Number(startedAt)).toBeLessThan(30);

  // Owner collects after a confirmation, with no photo.
  await session.getByRole("button", { name: "Pranie zabrane" }).click();
  const confirm = owner.getByRole("dialog");
  await expect(confirm.getByTestId("photo-input")).toHaveCount(0);
  await confirm.getByRole("button", { name: "Tak, zabrane" }).click();
  await expect(owner.getByTestId("active-session")).toHaveCount(0);

  // A neighbour sees it as collected and reports it is still hanging, with a photo.
  const { page: neighbour } = await residentIn(browser, neighbourRoom);
  await neighbour.goto("/suszarka");
  const row = neighbour.locator(`[data-session-id="${sessionId}"]`);
  await expect(row).toContainText(room);
  await row.getByRole("button", { name: "Pranie dalej wisi" }).click();
  await row.getByLabel(/Notatka/).fill("dalej wisi na drugiej suszarce");
  await row.getByTestId("photo-input").setInputFiles(await makeJpeg(neighbour, "zgloszenie"));
  await expect(row.getByAltText("Podgląd zdjęcia")).toBeVisible();
  await row.getByRole("button", { name: "Zgłoś adminowi" }).click();
  // The page refreshes and the entry is marked as already reported by me.
  await expect(row.getByText("zgłoszone")).toBeVisible();
  await expect(row.getByRole("button", { name: "Pranie dalej wisi" })).toHaveCount(0);

  // The owner's room cannot open the report photo.
  const reportPhoto = `/zdjecie/zgloszenie/${psql(`select id from still_hanging_reports where session_id = '${sessionId}'`)}`;
  expect((await owner.request.get(reportPhoto)).status()).toBe(404);

  // Admin sees the report with its photo and puts the entry back.
  const adminContext = await browser.newContext({ ...test.info().project.use });
  const admin = await adminContext.newPage();
  await login(admin, TEST_ADMIN);
  await admin.goto("/admin");
  const report = admin.locator(`[data-testid="report"][data-session-id="${sessionId}"]`);
  await expect(report).toContainText("dalej wisi na drugiej suszarce");
  await expect(report.getByAltText("Zdjęcie: zgłoszenie")).toBeVisible();
  await expect(report.getByRole("img")).toHaveCount(1);
  await report.getByRole("button", { name: /Przywróć wpis/ }).click();
  await expect(report).toHaveCount(0);
  await expect(admin.locator(`[data-testid="admin-active-session"][data-session-id="${sessionId}"]`)).toContainText(
    `Pokój ${room}`,
  );

  // Back on the owner's home page with the original timer.
  await owner.reload();
  await expect(owner.getByTestId("active-session")).toHaveCount(1);
});

test("photos older than the retention period are purged", async () => {
  const admin = adminClient();
  const path = `00000000-0000-0000-0000-00000000e2e0/${crypto.randomUUID()}.jpg`;
  const { error: uploadError } = await admin.storage
    .from("drying-photos")
    .upload(path, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), { contentType: "image/jpeg" });
  expect(uploadError).toBeNull();
  const sessionId = psql(
    `insert into drying_sessions (room_code, photo_path) values ('101', '${path}') returning id`,
  ).split("\n")[0];
  psql(`update storage.objects set created_at = now() - interval '8 days' where name = '${path}'`);

  const res = await fetch("http://127.0.0.1:54321/functions/v1/purge-photos", { method: "POST", headers: CRON_HEADERS });
  expect(res.status).toBe(200);
  expect((await res.json()).removed).toBeGreaterThanOrEqual(1);

  expect(psql(`select count(*) from storage.objects where name = '${path}'`)).toBe("0");
  expect(
    psql(`select coalesce(photo_path, 'null') || ' ' || (photos_deleted_at is not null) from drying_sessions where id = '${sessionId}'`),
  ).toBe("null true");
  psql(`delete from drying_sessions where id = '${sessionId}'`);
});

test("closing an entry asks first and can be undone for 15 minutes", async ({ browser }) => {
  const room = await freshRoom();
  const { page } = await residentIn(browser, room);
  await page.getByRole("link", { name: "Wywieszam pranie" }).click();
  await page.getByRole("button", { name: "Wywieszam pranie" }).click();
  await expect(page).toHaveURL(/\/\?wywieszone=1$/);
  const session = page.getByTestId("active-session");
  await expect(session).toHaveCount(1);
  // By id: a random room code may have entries from earlier runs.
  const sessionId = (await session.getAttribute("data-session-id"))!;
  const startedAt = psql(`select started_at::text from drying_sessions where id = '${sessionId}'`);

  // An accidental tap: the confirmation lets it go.
  await session.getByRole("button", { name: "Pranie zabrane" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Pranie na pewno zabrane?");
  await dialog.getByRole("button", { name: "Anuluj" }).click();
  await expect(dialog).toBeHidden();
  await expect(session).toHaveCount(1);
  // Esc closes it too, and focus goes back to the button that opened it.
  await session.getByRole("button", { name: "Pranie zabrane" }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(session.getByRole("button", { name: "Pranie zabrane" })).toBeFocused();

  // Closed, then undone.
  await session.getByRole("button", { name: "Pranie zabrane" }).click();
  await dialog.getByRole("button", { name: "Tak, zabrane" }).click();
  await expect(session).toHaveCount(0);

  // While someone's report "pranie dalej wisi" is open, only the admin decides.
  const reportId = psql(
    `insert into still_hanging_reports (session_id, reported_by)
     select '${sessionId}', id from profiles where email = 's000001@student.pg.edu.pl' returning id`,
  ).split("\n")[0];
  await page.getByTestId("recently-collected").getByRole("button", { name: "Cofnij" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Do tego wpisu jest zgłoszenie" })).toBeVisible();
  expect(psql(`select collected_at is not null from drying_sessions where id = '${sessionId}'`)).toBe("t");
  psql(`delete from still_hanging_reports where id = '${reportId}'`);
  await page.reload();

  await page.getByTestId("recently-collected").getByRole("button", { name: "Cofnij" }).click();
  await expect(session).toHaveCount(1);
  await expect(page.getByTestId("recently-collected")).toHaveCount(0);
  expect(
    psql(`select started_at::text || ' ' || (collected_at is null) || ' ' || (collected_photo_path is null)
            from drying_sessions where id = '${sessionId}'`),
  ).toBe(`${startedAt} true true`);

  // After 15 minutes "Cofnij" is no longer offered (the database refuses it too).
  await session.getByRole("button", { name: "Pranie zabrane" }).click();
  await dialog.getByRole("button", { name: "Tak, zabrane" }).click();
  await expect(page.getByTestId("recently-collected")).toHaveCount(1);
  // Move the whole story back in time (still visible to the room, closed 16 minutes ago).
  psql(`update drying_sessions set started_at = started_at - interval '1 hour',
               collected_at = now() - interval '16 minutes' where id = '${sessionId}'`);
  await page.reload();
  await expect(page.getByTestId("active-session")).toHaveCount(0);
  await expect(page.getByTestId("recently-collected")).toHaveCount(0);
});

test("laundry is hung and collected without photos, and counts from the end of the room's slot", async ({ browser }) => {
  const room = await freshRoom();
  const { page } = await residentIn(browser, room);
  // The room's slot ended at the start of this hour (one hour on machine 9, freed of earlier runs).
  psql(`delete from schedule_slots s using (select date_trunc('hour', now()) - interval '1 hour' as t) x
         where s.slot_date = (x.t at time zone 'Europe/Warsaw')::date
           and s.hour = extract(hour from x.t at time zone 'Europe/Warsaw') and s.machine = 9`);
  psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
        select (s at time zone 'Europe/Warsaw')::date, extract(hour from s at time zone 'Europe/Warsaw'), 9,
               '${room}', '${room}', '${room}', 'ok'
          from (select date_trunc('hour', now()) - interval '1 hour' as s) x
        on conflict (slot_date, hour, machine) do update set room_code = excluded.room_code, status = 'ok'`);
  psql(`update profiles set room_joined_at = now() - interval '1 day' where room_code = '${room}'`);
  try {
    // One tap: no photo needed.
    await page.getByRole("link", { name: "Wywieszam pranie" }).click();
    await page.getByRole("button", { name: "Wywieszam pranie" }).click();
    await expect(page).toHaveURL(/\/\?wywieszone=1$/);
    const session = page.getByTestId("active-session");
    await expect(session).toHaveCount(1);
    await expect(session.getByTestId("hanging-since")).toContainText("(koniec terminu)");

    // Collected without a photo of the rack, and undone.
    await session.getByRole("button", { name: "Pranie zabrane" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Tak, zabrane" }).click();
    await expect(page.getByTestId("active-session")).toHaveCount(0);
    await page.getByTestId("recently-collected").getByRole("button", { name: "Cofnij" }).click();
    await expect(page.getByTestId("active-session")).toHaveCount(1);
  } finally {
    psql(`delete from schedule_slots where machine = 9 and room_code = '${room}'`);
  }
});
