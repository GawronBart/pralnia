import { expect, test } from "@playwright/test";
import { formError, freshRoom, login, psql, residentIn } from "./helpers";

// "Nastawiam pranie": a plain link to the dormitory washing machine site (the
// booking screen is in bookings-ui.spec.ts). Each test puts the settings back.

const TEST_ADMIN = "s000001@student.pg.edu.pl";
const SITE = "https://pralki.ds.pg.edu.pl/";
const MACHINE_2 = "https://pralki.ds.pg.edu.pl/e2e/pralka-2";

const LINK_COLUMNS =
  "sheet_url, bookings_mode, wash_url, wash_help_url, wash_help_url_en, wash_url_machine_1, wash_url_machine_2, wash_url_machine_3, wash_url_machine_4, " +
  "wash_device_code_1, wash_device_code_2, wash_device_code_3, wash_device_code_4";

/** A slot of `room` on `machine` in the current hour, straight in the schedule. */
function slotNow(room: string, machine: number) {
  psql(`delete from schedule_slots s using (select date_trunc('hour', now()) as t) x
         where s.slot_date = (x.t at time zone 'Europe/Warsaw')::date
           and s.hour = extract(hour from x.t at time zone 'Europe/Warsaw') and s.machine = ${machine};
        insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
        select (t at time zone 'Europe/Warsaw')::date, extract(hour from t at time zone 'Europe/Warsaw'), ${machine},
               '${room}', '${room}', '${room}', 'ok'
          from (select date_trunc('hour', now()) as t) x`);
}

/** Runs `body` and restores the settings it may change. */
async function keepingSettings(body: () => Promise<void>) {
  const saved = psql(`select row_to_json(x)::text from (select ${LINK_COLUMNS} from settings) x`);
  try {
    await body();
  } finally {
    psql(`update settings s set (${LINK_COLUMNS}) = (select ${LINK_COLUMNS}
            from json_populate_record(null::settings, '${saved.replace(/'/g, "''")}'::json))`);
  }
}

test("the home page links to the washing machine site in a new tab, below the laundry", async ({ browser }) => {
  const { page } = await residentIn(browser, await freshRoom());
  const wash = page.getByTestId("wash-link");
  await expect(wash).toHaveAttribute("href", SITE);
  await expect(wash).toHaveAttribute("target", "_blank");
  await expect(wash).toHaveAttribute("rel", "noopener noreferrer");
  await expect(wash).toHaveAccessibleName(
    "Nastawiam pranie (strona pralek akademika, otwiera się w nowej karcie)",
  );
  await expect(wash).toHaveAttribute("data-primary", "false");
  await expect(page.getByTestId("wash")).toContainText(
    "Strona pralek akademika: płacisz i dostajesz kod do pralki.",
  );
  const help = page.getByTestId("wash-help");
  await expect(help).toHaveAttribute("href", "https://pralki.ds.pg.edu.pl/pl/help");
  await expect(help).toHaveAccessibleName("Instrukcja (otwiera się w nowej karcie)");
  // No slot of the room: no machine, so no device number.
  await expect(page.getByTestId("wash-device")).toHaveCount(0);
  // "Wywieszam pranie" stays the main button and comes right after it.
  const hang = page.getByRole("link", { name: "Wywieszam pranie" });
  await expect(hang).toHaveClass(/btn-primary/);
  expect(
    await page.getByTestId("wash").evaluate((el, h) => el.nextElementSibling?.textContent === h, "Wywieszam pranie"),
  ).toBe(true);
});

test("during the room's slot the button leads to that machine and Wywieszam pranie is outlined", async ({ browser }) => {
  const room = await freshRoom();
  await keepingSettings(async () => {
    // No sheet while this test runs, so the sync cannot remove the test slot.
    psql(`update settings set sheet_url = null, bookings_mode = 'on', wash_url_machine_2 = '${MACHINE_2}'`);
    slotNow(room, 2);
    try {
      const { page } = await residentIn(browser, room);
      const wash = page.getByTestId("wash-link");
      await expect(wash).toHaveAttribute("data-primary", "true");
      await expect(wash).toHaveClass(/btn-primary/);
      await expect(wash).toHaveAttribute("href", MACHINE_2);
      // The device number to type on the site, from the defaults (3351-3354).
      await expect(page.getByTestId("wash-device")).toHaveText("Pralka 2, kod urządzenia: 3352");
      await expect(page.getByRole("link", { name: "Wywieszam pranie" })).toHaveClass(/btn-secondary/);
      await expect(page.getByTestId("next-booking")).toContainText("pralka 2");
    } finally {
      psql(`delete from schedule_slots where machine = 2 and room_code = '${room}'`);
    }
  });
});

test("a machine without a link of its own: the button buys by its device number, shown below", async ({ browser }) => {
  const room = await freshRoom();
  await keepingSettings(async () => {
    psql(`update settings set sheet_url = null, bookings_mode = 'on', wash_url_machine_3 = null, wash_device_code_3 = '3353'`);
    slotNow(room, 3);
    try {
      const { page } = await residentIn(browser, room);
      const wash = page.getByTestId("wash-link");
      await expect(wash).toHaveAttribute("data-primary", "true");
      await expect(wash).toHaveAttribute("href", "https://pralki.ds.pg.edu.pl/transaction?device=3353");
      await expect(page.getByTestId("wash-device")).toHaveText("Pralka 3, kod urządzenia: 3353");

      await page.context().addCookies([{ name: "lang", value: "en", url: "http://localhost:3000" }]);
      await page.goto("/");
      await expect(page.getByTestId("wash-device")).toHaveText("Machine 3, device number: 3353");

      // Without a code: the general site and no number.
      psql("update settings set wash_device_code_3 = null");
      await page.goto("/");
      await expect(wash).toHaveAttribute("href", SITE);
      await expect(page.getByTestId("wash-device")).toHaveCount(0);
    } finally {
      psql(`delete from schedule_slots where machine = 3 and room_code = '${room}'`);
    }
  });
});

test("an empty site link hides the button; the admin accepts https links only", async ({ browser, page }) => {
  await keepingSettings(async () => {
    await login(page, TEST_ADMIN);
    await page.goto("/admin/ustawienia");
    const site = page.getByLabel("Strona pralek (przycisk „Nastawiam pranie”)");
    await expect(site).toHaveValue(SITE);
    await expect(page.getByLabel("Instrukcja (EN)")).toHaveValue("https://pralki.ds.pg.edu.pl/en/help");

    await site.fill("http://pralki.ds.pg.edu.pl/");
    await page.getByLabel("Link pralki 3").fill("https://pralki.ds.pg.edu.pl/e2e/pralka-3");
    const code3 = page.getByLabel("Kod urządzenia pralki 3");
    await expect(code3).toHaveValue("3353");
    await code3.fill("33a3");
    await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
    await expect(formError(page)).toContainText("Strona pralek: wklej adres zaczynający się od https://.");
    await expect(formError(page)).toContainText("Kod urządzenia pralki 3: same cyfry, do 12 (puste = bez kodu).");
    expect(psql("select wash_url || ' ' || wash_device_code_3 from settings")).toBe(`${SITE} 3353`);

    // What was typed stays after the error.
    await expect(site).toHaveValue("http://pralki.ds.pg.edu.pl/");
    await expect(page.getByLabel("Link pralki 3")).toHaveValue("https://pralki.ds.pg.edu.pl/e2e/pralka-3");
    await expect(code3).toHaveValue("33a3");
    await site.fill("");
    await code3.fill(" 4444 ");
    await page.getByLabel("Kod urządzenia pralki 4").fill("");
    await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
    await expect(page.getByRole("status")).toHaveText("Zapisano ustawienia.");
    expect(psql("select coalesce(wash_url, '-') || ' ' || wash_url_machine_3 from settings")).toBe(
      "- https://pralki.ds.pg.edu.pl/e2e/pralka-3",
    );
    expect(psql("select wash_device_code_3 || ' ' || coalesce(wash_device_code_4, '-') from settings")).toBe("4444 -");

    const { page: resident } = await residentIn(browser, await freshRoom());
    await expect(resident.getByRole("link", { name: "Wywieszam pranie" })).toHaveClass(/btn-primary/);
    await expect(resident.getByTestId("wash-link")).toHaveCount(0);
  });
});

test("the button in English opens the English instructions", async ({ browser }) => {
  const { page } = await residentIn(browser, await freshRoom());
  await page.context().addCookies([{ name: "lang", value: "en", url: "http://localhost:3000" }]);
  await page.goto("/");
  await expect(page.getByTestId("wash-link")).toHaveAccessibleName(
    "Start a wash (dormitory washing machine site, opens in a new tab)",
  );
  await expect(page.getByTestId("wash")).toContainText(
    "The dormitory washing machine site: pay and get a code for the machine.",
  );
  await expect(page.getByTestId("wash-help")).toHaveAttribute("href", "https://pralki.ds.pg.edu.pl/en/help");
  await expect(page.getByTestId("wash-help")).toHaveAccessibleName("Instructions (opens in a new tab)");
});
