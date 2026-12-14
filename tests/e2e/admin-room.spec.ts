import { expect, test } from "@playwright/test";
import { formError, freshRoom, login, psql, residentIn } from "./helpers";

// The database shows an admin the laundry of every room (the panel needs it);
// the home page is about the admin's own room only.

const TEST_ADMIN = "s000001@student.pg.edu.pl";

const setRoom = (room: string | null) =>
  psql(`update profiles set room_code = ${room ? `'${room}'` : "null"} where email = '${TEST_ADMIN}'`);

const hang = (room: string, hoursAgo: number) =>
  psql(`insert into drying_sessions (room_code, started_at) values ('${room}', now() - interval '${hoursAgo} hours') returning id`)
    .split("\n")[0];

const collected = (id: string) => psql(`select collected_at is not null from drying_sessions where id = '${id}'`);

test("an admin's home page shows and collects the laundry of the admin's own room only", async ({ page, browser }) => {
  test.slow();
  const [own, other] = [await freshRoom(), await freshRoom()];
  const resident = await residentIn(browser, other);
  const before = psql(`select coalesce(room_code, '') from profiles where email = '${TEST_ADMIN}'`);
  const foreign = hang(other, 1);
  const ids = [foreign];
  try {
    await login(page, TEST_ADMIN);
    setRoom(own);
    const entries = page.getByTestId("active-session");

    // Only another room's laundry hangs: nothing here, no step 4.
    await page.goto("/");
    await expect(page.getByTestId("room-code")).toHaveText(own);
    await expect(page.getByText("Nic nie wisi.")).toBeVisible();
    await expect(entries).toHaveCount(0);
    await expect(page.getByTestId("step-collect")).toHaveCount(0);
    await expect(page.getByTestId("reminder-at")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Pranie zabrane" })).toHaveCount(0);

    // Their own laundry: that one entry, and it can be collected.
    const mine = hang(own, 2);
    ids.push(mine);
    await page.reload();
    await expect(entries).toHaveCount(1);
    await expect(entries).toHaveAttribute("data-session-id", mine);
    await page.getByRole("button", { name: "Pranie zabrane" }).click();
    await page.getByRole("button", { name: "Tak, zabrane" }).click();
    await expect(page.getByTestId("recently-collected")).toHaveCount(1);
    await expect(entries).toHaveCount(0);
    expect(collected(mine)).toBe("t");
    expect(collected(foreign)).toBe("f");

    // A page left open with another room's entry does not collect it any more.
    setRoom(other);
    await page.reload();
    await expect(entries).toHaveAttribute("data-session-id", foreign);
    setRoom(own);
    await page.getByRole("button", { name: "Pranie zabrane" }).click();
    await page.getByRole("button", { name: "Tak, zabrane" }).click();
    await expect(formError(page)).toHaveText("Nieznany wpis.");
    expect(collected(foreign)).toBe("f");

    // The whole rack and the panel still show every room.
    await page.goto("/suszarka");
    await expect(page.getByText(other, { exact: true })).toBeVisible();
    await page.goto("/admin");
    await expect(page.getByText(`Pokój ${other}`, { exact: true }).first()).toBeVisible();

    // The resident of that room still sees and collects their own.
    await resident.page.goto("/");
    await expect(resident.page.getByTestId("active-session")).toHaveAttribute("data-session-id", foreign);
    await resident.page.getByRole("button", { name: "Pranie zabrane" }).click();
    await resident.page.getByRole("button", { name: "Tak, zabrane" }).click();
    await expect(resident.page.getByTestId("recently-collected")).toHaveCount(1);
    expect(collected(foreign)).toBe("t");
  } finally {
    setRoom(before || null);
    psql(`delete from drying_sessions where id in (${ids.map((id) => `'${id}'`).join(", ")})`);
    await resident.page.context().close();
  }
});
