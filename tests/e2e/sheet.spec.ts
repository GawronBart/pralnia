import { expect, test } from "@playwright/test";
import { startFakeSheet, type FakeSheet } from "./fake-sheet";
import { login, psql, residentIn } from "./helpers";

const TEST_ADMIN = "s000001@student.pg.edu.pl";

test.describe.configure({ mode: "serial" });

// The sync reads the sheet through the Sheets API: here the fake Google (./fake-sheet.ts).
let sheet: FakeSheet;
test.beforeAll(async () => {
  sheet = await startFakeSheet();
});
test.afterAll(() => sheet?.stop());

test("admin syncs the sheet through the API (all P tabs) on demand", async ({ page }) => {
  await login(page, TEST_ADMIN);
  await page.goto("/admin/grafik");
  // The button refuses a second sync within 25 s: clear recent runs right before clicking.
  psql("delete from sheet_sync_runs where started_at > now() - interval '1 minute'");
  await page.getByRole("button", { name: "Synchronizuj teraz" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Zsynchronizowano" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("sync-status")).toContainText("do wyjaśnienia:");
  // All P tabs were read (the page no longer lists them).
  expect(psql("select array_to_string(tabs, ',') from sheet_sync_runs order by started_at desc limit 1")).toMatch(/P1.*P2/);
  await expect(page.getByTestId("week-grid")).toBeVisible();
});

test("when Google refuses, the run ends as an error for the admin and the schedule stays", async ({ page }) => {
  const day = sheet.day(1);
  psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
        values ('${day}', 9, 3, '212b', '212B', '212B', 'ok')
        on conflict (slot_date, hour, machine) do update set room_code = '212B', status = 'ok'`);
  sheet.google.failWith = 403;
  try {
    await login(page, TEST_ADMIN);
    await page.goto("/admin/grafik");
    psql("delete from sheet_sync_runs where started_at > now() - interval '1 minute'");
    await page.getByRole("button", { name: "Synchronizuj teraz" }).click();
    await expect(page.getByRole("alert")).toBeVisible({ timeout: 30_000 });
    await page.reload();
    await expect(page.getByTestId("sync-status")).toContainText("błąd: Brak dostępu do arkusza: udostępnij go kontu");
    // Nothing was deleted: the slot the sheet no longer shows is still there.
    expect(psql(`select room_code from schedule_slots where slot_date = '${day}' and hour = 9 and machine = 3`)).toBe("212B");
  } finally {
    sheet.google.failWith = null;
    psql(`delete from schedule_slots where slot_date = '${day}' and hour = 9 and machine = 3`);
  }
});

test("a sync clears entries that are no longer unclear", async ({ page }) => {
  const n = 10000 + Math.floor(Math.random() * 89000);
  const stale = `${n}`;
  // Left over from an earlier sync: the admin has added the room since then.
  // The random room may exist from earlier runs (and be in use): only remove it if created here.
  const inserted = psql(`insert into rooms (code) values ('${stale}A') on conflict do nothing returning code`);
  const createdRoom = inserted.split("\n")[0] === `${stale}A`;
  psql(`insert into sheet_issues (normalized_value, example_raw, kind, candidates, occurrences)
        values ('${stale}', '${stale}', 'unknown', '{}', 1) on conflict do nothing`);
  try {
    await login(page, TEST_ADMIN);
    await page.goto("/admin/grafik");
    await expect(page.getByTestId("sheet-issue").filter({ hasText: `„${stale}”` })).toHaveCount(1);

    psql("delete from sheet_sync_runs where started_at > now() - interval '1 minute'");
    await page.getByRole("button", { name: "Synchronizuj teraz" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Zsynchronizowano" })).toBeVisible({ timeout: 30_000 });
    await page.reload();
    await expect(page.getByTestId("sheet-issue").filter({ hasText: `„${stale}”` })).toHaveCount(0);
    expect(psql(`select resolution from sheet_issues where normalized_value = '${stale}'`)).toBe("auto");

    // The list matches the count reported by the sync, and never suggests existing rooms.
    const reported = (await page.getByTestId("sync-status").textContent())?.match(/do wyjaśnienia: (\d+)/)?.[1];
    await expect(page.getByTestId("sheet-issue")).toHaveCount(Number(reported));
    const existing = psql("select string_agg(code, ',') from rooms").split(",");
    for (const box of await page.locator('input[name="code"]').all()) {
      expect(existing).not.toContain(await box.getAttribute("value"));
    }
  } finally {
    psql(`delete from sheet_issues where normalized_value = '${stale}'`);
    if (createdRoom) psql(`delete from rooms where code = '${stale}A'`);
  }
});

test("admin resolves unclear entries and sees limit violations", async ({ page }) => {
  // Locally the real sheet brings dozens of room suggestions; the page is long.
  test.setTimeout(90_000);
  const savedUrl = psql("select coalesce(sheet_url, '') from settings");
  const savedLimit = psql("select coalesce(weekly_washes_per_person::text, 'null') from settings");
  // No sheet while this test runs, so the 5-minute sync cannot replace the test data.
  psql("update settings set sheet_url = null, weekly_washes_per_person = 3");
  const n = 10000 + Math.floor(Math.random() * 89000);
  const [room, bare, newRoom] = [`${n}A`, `${n + 1}`, `${n + 2}C`];
  const monday = psql("select date_trunc('week', (now() at time zone 'Europe/Warsaw')::date)::date");

  try {
    psql(`insert into rooms (code) values ('${room}'), ('${bare}A'), ('${bare}B') on conflict do nothing`);
    psql(`insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
          select '${monday}'::date, h, m, '${room.toLowerCase()}', '${room}', '${room}', 'ok'
            from generate_series(6, 7) h, (values (7), (8)) mm(m); -- machines the real sheet does not use
          insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status) values
            ('${monday}'::date + 1, 7, 9, '${newRoom.toLowerCase()}', '${newRoom}', null, 'unknown');
          insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status, segment_rooms)
          values ('${monday}'::date + 1, 6, 9, '${bare}', '${bare}', null, 'segment', array['${bare}A', '${bare}B']);
          insert into sheet_issues (normalized_value, example_raw, kind, candidates, occurrences) values
            ('${bare}', '${bare}', 'segment', array['${bare}A', '${bare}B'], 1),
            ('${newRoom}', '${newRoom.toLowerCase()}', 'unknown', '{}', 1)
          on conflict do nothing`);

    await login(page, TEST_ADMIN);
    await page.goto("/admin");
    const violation = page.getByTestId("limit-violation").filter({ hasText: `Pokój ${room}` });
    await expect(violation).toContainText("4 prań");
    await expect(violation).toContainText("(limit 3)");

    await page.goto("/admin/grafik");
    // A value matching several rooms is a segment, not "do wyjaśnienia"; an alias still wins.
    await expect(page.getByTestId("sheet-issue").filter({ hasText: `„${bare}”` })).toHaveCount(0);
    const segment = page.getByTestId("sheet-segment").filter({ hasText: `„${bare}”` });
    await expect(segment).toContainText(`segment: ${bare}A, ${bare}B`);
    // Random rooms may already have accounts from earlier runs: compare with the database.
    const count = (room: string) => psql(`select count(*) from profiles where room_code = '${room}'`);
    const label = (room: string) => `${room} (${count(room) === "0" ? "brak" : count(room)})`;
    await expect(segment.getByTestId("segment-accounts")).toHaveText(`Konta: ${label(`${bare}A`)}, ${label(`${bare}B`)}`);
    await segment.getByRole("button", { name: `To ${bare}B` }).click();
    await expect(page.getByTestId("sheet-segment").filter({ hasText: `„${bare}”` })).toHaveCount(0);
    expect(psql(`select room_code from schedule_slots where normalized_value = '${bare}' and slot_date = '${monday}'::date + 1`)).toBe(`${bare}B`);

    // Suggested new rooms: keep only ours ticked, then add.
    const accept = page.getByRole("button", { name: "Dodaj zaznaczone jako pokoje" });
    // All boxes at once: one by one takes too long with the real sheet's suggestions.
    await page.locator('input[name="code"]').evaluateAll((boxes, keep) => {
      for (const box of boxes as HTMLInputElement[]) if (box.value !== keep && box.checked) box.click();
    }, newRoom);
    await expect(page.locator('input[name="code"]:checked')).toHaveCount(1);
    await accept.click();
    await expect.poll(() => psql(`select count(*) from rooms where code = '${newRoom}'`)).toBe("1");
    await expect(page.getByTestId("sheet-issue").filter({ hasText: `„${newRoom.toLowerCase()}”` })).toHaveCount(0);
    expect(psql(`select status from schedule_slots where normalized_value = '${newRoom}'`)).toBe("ok");
  } finally {
    psql(`delete from schedule_slots where normalized_value in ('${room}', '${bare}', '${newRoom}')`);
    psql(`delete from sheet_issues where normalized_value in ('${bare}', '${newRoom}')`);
    psql(`update settings set sheet_url = ${savedUrl ? `'${savedUrl}'` : "null"},
          weekly_washes_per_person = ${savedLimit}`);
  }
});

test("laundry from a segment room is linked to the segment slot", async ({ browser, page }) => {
  const savedUrl = psql("select coalesce(sheet_url, '') from settings");
  // No sheet while this test runs, so the 5-minute sync cannot remove the test slot.
  psql("update settings set sheet_url = null");
  const n = `${10000 + Math.floor(Math.random() * 89000)}`;
  const [a1, a2] = [`${n}A1`, `${n}A2`];
  try {
    psql(`insert into rooms (code) values ('${a1}'), ('${a2}') on conflict do nothing;
          insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status, segment_rooms)
          select (t at time zone 'Europe/Warsaw')::date, extract(hour from t at time zone 'Europe/Warsaw'), 9,
                 '${n}', '${n}', null, 'segment', array['${a1}', '${a2}']
            from (select now() - interval '30 minutes' as t) x;
          insert into sheet_issues (normalized_value, example_raw, kind, candidates, occurrences)
          values ('${n}', '${n}', 'segment', array['${a1}', '${a2}'], 1) on conflict do nothing`);

    const { page: resident } = await residentIn(browser, a1);
    await resident.getByTestId("step-hang").getByRole("link").click();
    await resident.getByRole("button", { name: "Wywieszam pranie" }).click();
    await expect(resident).toHaveURL(/\/\?wywieszone=1$/);
    await expect(resident.getByTestId("active-session")).toHaveCount(1);
    expect(
      psql(`select s.normalized_value from drying_sessions d join schedule_slots s on s.id = d.slot_id
             where d.room_code = '${a1}'`),
    ).toBe(n);

    await login(page, TEST_ADMIN);
    await page.goto("/admin/grafik");
    const segment = page.getByTestId("sheet-segment").filter({ hasText: `„${n}”` });
    await expect(segment).toContainText(`segment: ${a1}, ${a2}`);
    await expect(segment.getByTestId("segment-accounts")).toHaveText(`Konta: ${a1} (1), ${a2} (brak)`);
  } finally {
    psql(`delete from sheet_issues where normalized_value = '${n}';
          update drying_sessions set slot_id = null where room_code = '${a1}';
          delete from schedule_slots where normalized_value = '${n}'`);
    psql(`update settings set sheet_url = ${savedUrl ? `'${savedUrl}'` : "null"}`);
  }
});
