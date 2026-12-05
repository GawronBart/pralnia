import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { deviceNo, freshRoom, joinRoom, login, newInvite, psql, residentIn } from "./helpers";

// Phones join with the group link and a room; nothing else makes an account.

const TEST_ADMIN = "s000001@student.pg.edu.pl";

/** An anonymous sign-in straight to Supabase, as a script could try it. */
async function signInDirectly(data: Record<string, string>) {
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false },
  });
  return client.auth.signInAnonymously({ options: { data } });
}

test("without a working link no phone account is made, not even straight through Supabase", async ({ page }) => {
  const room = await freshRoom();
  const before = psql("select count(*) from profiles where invite_id is not null");

  await page.goto("/dolacz/AAAAAAAAAAAAAAAAAAAAAA");
  await expect(page.getByTestId("invite-invalid")).toHaveText(
    "Ten link wygasł albo został wyłączony. Poproś o nowy w grupie akademika.",
  );
  await expect(page.getByLabel("Szukaj pokoju")).toHaveCount(0);

  const attempts: Record<string, string>[] = [{}, { room }, { invite: "AAAAAAAAAAAAAAAAAAAAAA", room }];
  for (const data of attempts) {
    const { data: result, error } = await signInDirectly(data);
    expect(error?.status).toBe(403);
    expect(result.session).toBeNull();
  }
  expect(psql("select count(*) from profiles where invite_id is not null")).toBe(before);
});

test("with the link a phone joins its room; a link turned off lets nobody new in", async ({ page, browser }) => {
  const room = await freshRoom();
  const token = newInvite();
  const userId = await joinRoom(page, room, token);
  await expect(page.getByTestId("room-code")).toHaveText(room);
  expect(psql(`select (i.token = '${token}') || ' ' || i.uses from profiles p join invites i on i.id = p.invite_id
                where p.id = '${userId}'`)).toBe("true 1");

  psql(`update invites set disabled_at = now() where token = '${token}'`);
  const other = await browser.newContext(test.info().project.use);
  const late = await other.newPage();
  await late.goto(`/dolacz/${token}`);
  await expect(late.getByTestId("invite-invalid")).toBeVisible();
  const { error } = await signInDirectly({ invite: token, room });
  expect(error?.status).toBe(403);
  // The phone that joined before keeps working.
  await page.reload();
  await expect(page.getByTestId("room-code")).toHaveText(room);
  await other.close();
});

test("the link turned off while the room window is open: the phone is told, no account", async ({ page }) => {
  const room = await freshRoom();
  const token = newInvite();
  await page.goto(`/dolacz/${token}`);
  psql(`update invites set disabled_at = now() where token = '${token}'`);
  await page.getByLabel("Szukaj pokoju").fill(room);
  await page.getByRole("radio", { name: room, exact: true }).check({ force: true });
  await page.getByRole("button", { name: `Dołącz do pokoju ${room}` }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Ten link wygasł" })).toBeVisible();
  expect(psql(`select count(*) from profiles where room_code = '${room}'`)).toBe("0");
});

test("the room list finds a room by the sheet's name for it", async ({ page }) => {
  const room = await freshRoom();
  const alias = `${room}1`;
  psql(`insert into room_aliases (normalized_raw, room_code) values ('${alias}', '${room}')`);
  try {
    await page.goto(`/dolacz/${newInvite()}`);
    await page.getByLabel("Szukaj pokoju").fill(alias.toLowerCase());
    const choice = page.getByRole("radio", { name: new RegExp(`^${room}`) });
    await expect(choice).toHaveCount(1);
    await expect(page.locator("label").filter({ has: choice })).toContainText(`też ${alias}`);
  } finally {
    psql(`delete from room_aliases where normalized_raw = '${alias}'`);
  }
});

test("only the phone that booked sees Wypisz; another phone of the room sees whose it is", async ({ browser }) => {
  const mode = psql("select bookings_mode from settings");
  psql("update settings set bookings_mode = 'on'");
  const room = await freshRoom();
  const day = psql("select (current_date + 3)::text");
  try {
    const mine = await residentIn(browser, room);
    const other = await residentIn(browser, room);
    psql(`delete from schedule_slots where slot_date = '${day}' and machine = 9 and hour in (10, 12)`);
    psql(`update bookings set status = 'failed', ended_at = now()
           where slot_date = '${day}' and machine = 9 and status in ('pending', 'active')`);
    psql(`insert into bookings (room_code, slot_date, first_hour, hours, machine, status, created_by, confirmed_at) values
          ('${room}', '${day}', 10, 1, 9, 'active', '${mine.userId}', now()),
          ('${room}', '${day}', 12, 1, 9, 'active', '${other.userId}', now())`);

    await mine.page.goto("/zapisy");
    const rows = mine.page.getByTestId("room-booking");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "10:00" }).getByRole("button", { name: "Wypisz" })).toBeVisible();
    const others = rows.filter({ hasText: "12:00" });
    await expect(others).toContainText("z innego telefonu");
    await expect(others.getByRole("button", { name: "Wypisz" })).toHaveCount(0);
  } finally {
    psql(`update bookings set status = 'failed', ended_at = now() where room_code = '${room}'`);
    psql(`update settings set bookings_mode = '${mode}'`);
  }
});

test("an admin blocks a phone: it loses access at once and is told", async ({ browser, page }) => {
  const room = await freshRoom();
  const phone = await residentIn(browser, room);
  const number = deviceNo(phone.userId);

  await login(page, TEST_ADMIN);
  await page.goto("/admin/urzadzenia");
  const row = page.getByTestId("device").filter({ has: page.getByRole("cell", { name: number, exact: true }) });
  await expect(row).toContainText(room);
  await row.getByRole("button", { name: "Zablokuj urządzenie" }).click();
  await expect(row).toContainText("zablokowany");

  await phone.page.goto("/");
  await expect(phone.page).toHaveURL(/\/witaj\?powod=zablokowane$/);
  await expect(phone.page.getByRole("status")).toHaveText(
    "To urządzenie zostało zablokowane. Jeśli to pomyłka, napisz do opiekuna suszarni.",
  );
  expect(psql(`select blocked_at is not null from profiles where id = '${phone.userId}'`)).toBe("t");

  await row.getByRole("button", { name: "Odblokuj" }).click();
  await expect(row.getByRole("button", { name: "Zablokuj urządzenie" })).toBeVisible();
});

test("the app from the home screen (iPhone): the pasted group link leads to the room window", async ({ page }) => {
  const room = await freshRoom();
  const token = newInvite();
  await page.goto("/");
  await expect(page).toHaveURL(/\/witaj$/);
  await page.getByLabel("Masz link? Wklej go tutaj").fill("nie link");
  await page.getByRole("button", { name: "Otwórz" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "To nie wygląda na link" })).toBeVisible();
  await page.getByLabel("Masz link? Wklej go tutaj").fill(`Link do pralni: http://localhost:3000/dolacz/${token}`);
  await page.getByRole("button", { name: "Otwórz" }).click();
  await expect(page).toHaveURL(new RegExp(`/dolacz/${token}$`));
  await joinRoom(page, room, token);
  await expect(page.getByTestId("room-code")).toHaveText(room);
});
