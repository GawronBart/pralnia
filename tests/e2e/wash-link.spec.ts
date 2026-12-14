import { expect, test, type Page } from "@playwright/test";
import { formError, freshRoom, login, psql, residentIn } from "./helpers";

// The card "Nastawiam pranie": the drawing with device numbers, how to pay and a
// plain link to the dormitory washing machine site (booking: bookings-ui.spec.ts). Each test puts the settings back.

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

/** The card opened by its heading. */
async function openCard(page: Page) {
  const card = page.getByTestId("wash-card");
  await expect(card).toHaveJSProperty("open", false);
  await card.locator("summary").click();
  return card;
}

/** What is under the machines of the drawing: "Pralka 1 kod urządzenia 3351". */
const underMachines = async (page: Page) =>
  (await page.getByTestId("wash-card").getByRole("listitem").filter({ hasText: /^(Pralka|Machine) \d/ }).allTextContents()).map(
    (text) => text.replace(/\s+/g, " ").trim(),
  );

test("without a slot the card is folded; inside the drawing, the steps and the link in a new tab", async ({ browser }) => {
  await keepingSettings(async () => {
    psql(`update settings set sheet_url = null, bookings_mode = 'on',
            wash_device_code_1 = '3351', wash_device_code_2 = '9992', wash_device_code_3 = null, wash_device_code_4 = '3354'`);
    const { page } = await residentIn(browser, await freshRoom());
    for (const path of ["/", "/zapisy"]) {
      await page.goto(path);
      // One card, only its heading; nothing to pay for elsewhere on the page.
      await expect(page.getByTestId("wash-card")).toHaveCount(1);
      await expect(page.getByTestId("wash-link")).toBeHidden();
      await expect(page.getByTestId("wash-device")).toHaveCount(0);
      const card = await openCard(page);
      await expect(card.locator("summary")).toHaveText("Nastawiam pranie");
      await expect(card.getByRole("figure", { name: "Schemat pralni: okno po lewej, drzwi po prawej" })).toBeVisible();

      // The numbers from the settings; a machine without one has none, and nothing is marked.
      expect(await underMachines(page)).toEqual([
        "Pralka 1 kod urządzenia 3351",
        "Pralka 2 kod urządzenia 9992",
        "Pralka 3",
        "Pralka 4 kod urządzenia 3354",
      ]);
      await expect(card.locator("[data-mine=true]")).toHaveCount(0);
      await expect(card.locator("ol li")).toHaveText([
        "Wejdź na stronę pralek (przycisk niżej).",
        "Zaloguj się kontem PG. Bez konta PG wpisz swój adres e-mail i wybierz „Zaloguj się używając maila”.",
        "Wpisz kod swojej pralki z rysunku (jest też przy pralce, obok kodu QR).",
        "Wybierz program i zapłać.",
        "Pokaż kod kreskowy z telefonu czytnikowi obok pralki (ma jej numer). Kod przyjdzie też e-mailem.",
      ]);

      const pay = card.getByTestId("wash-link");
      await expect(pay).toHaveAttribute("href", SITE);
      await expect(pay).toHaveAttribute("target", "_blank");
      await expect(pay).toHaveAttribute("rel", "noopener noreferrer");
      await expect(pay).toHaveAccessibleName(
        "Przejdź do płatności (strona pralek akademika, otwiera się w nowej karcie)",
      );
      await expect(pay).toHaveAttribute("data-primary", "false");
      const help = card.getByTestId("wash-help");
      await expect(help).toHaveAttribute("href", "https://pralki.ds.pg.edu.pl/pl/help");
      await expect(help).toHaveAccessibleName("Pełna instrukcja (otwiera się w nowej karcie)");
    }
    // At home "Wywieszam pranie" comes right after the card and stays the main button.
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Wywieszam pranie" })).toHaveClass(/btn-primary/);
    expect(await page.getByTestId("wash-card").evaluate((el) => el.nextElementSibling?.textContent)).toBe("Wywieszam pranie");
  });
});

test("the numbers fit under the machines at 320 and 375 px", async ({ browser }) => {
  const { page } = await residentIn(browser, await freshRoom());
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await openCard(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    // One line each (at most 20 px text on a 25 px line).
    for (const code of ["3351", "3352", "3353", "3354"]) {
      const box = await page.getByTestId("wash-card").getByText(code, { exact: true }).boundingBox();
      expect(box!.height).toBeLessThan(30);
    }
  }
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

test("a machine without a link of its own: the button opens the site (email login there), with the device number below", async ({ browser }) => {
  const room = await freshRoom();
  await keepingSettings(async () => {
    psql(`update settings set sheet_url = null, bookings_mode = 'on', wash_url_machine_3 = null, wash_device_code_3 = '3353'`);
    slotNow(room, 3);
    try {
      const { page } = await residentIn(browser, room);
      const wash = page.getByTestId("wash-link");
      await expect(wash).toHaveAttribute("data-primary", "true");
      await expect(wash).toHaveAttribute("href", SITE);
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

test("an empty site link hides the card; the admin accepts https links only", async ({ browser, page }) => {
  await keepingSettings(async () => {
    await login(page, TEST_ADMIN);
    await page.goto("/admin/ustawienia");
    const site = page.getByLabel("Strona pralek (karta „Nastawiam pranie”)");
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
    await expect(resident.getByTestId("wash-card")).toHaveCount(0);
  });
});

test("during the slot the card is open with its machine marked; folded, the number stays", async ({ browser }) => {
  const room = await freshRoom();
  await keepingSettings(async () => {
    psql("update settings set sheet_url = null, bookings_mode = 'on', wash_device_code_3 = '3353'");
    slotNow(room, 3);
    try {
      const { page } = await residentIn(browser, room);
      for (const path of ["/", "/zapisy"]) {
        await page.goto(path);
        const card = page.getByTestId("wash-card");
        await expect(card.getByTestId("wash-machine-3")).toBeVisible();
        expect((await underMachines(page))[2]).toBe("Pralka 3 kod urządzenia 3353 Twój termin");
        await expect(card.locator("[data-mine=true]")).toHaveCount(1);
        // Folded by hand: the heading still says which machine and number.
        await card.locator("summary").click();
        await expect(card.getByTestId("wash-link")).toBeHidden();
        await expect(card.getByTestId("wash-device")).toBeVisible();
        await expect(card.getByTestId("wash-device")).toHaveText("Pralka 3, kod urządzenia: 3353");
      }
    } finally {
      psql(`delete from schedule_slots where machine = 3 and room_code = '${room}'`);
    }
  });
});

test("a slot in three days marks the machine, the card stays folded", async ({ browser }) => {
  const room = await freshRoom();
  const day = psql("select (current_date + 3)::text");
  await keepingSettings(async () => {
    psql("update settings set sheet_url = null, bookings_mode = 'on'");
    psql(`delete from schedule_slots where slot_date = '${day}' and hour = 14 and machine = 4;
          insert into schedule_slots (slot_date, hour, machine, raw_value, normalized_value, room_code, status)
          values ('${day}', 14, 4, '${room}', '${room}', '${room}', 'ok')`);
    try {
      const { page } = await residentIn(browser, room);
      const card = await openCard(page);
      await expect(card.getByTestId("wash-machine-4")).toContainText("Twój termin");
      await expect(card.getByTestId("wash-device")).toHaveCount(0);
    } finally {
      psql(`delete from schedule_slots where machine = 4 and room_code = '${room}'`);
    }
  });
});

test("the card in English", async ({ browser }) => {
  const { page } = await residentIn(browser, await freshRoom());
  await page.context().addCookies([{ name: "lang", value: "en", url: "http://localhost:3000" }]);
  await page.goto("/");
  const card = await openCard(page);
  await expect(card.locator("summary")).toHaveText("Start a wash");
  expect((await underMachines(page))[0]).toBe("Machine 1 device number 3351");
  await expect(card).toContainText("enter your email address and choose “Login using email”");
  await expect(card.getByTestId("wash-link")).toHaveAccessibleName(
    "Go to payment (dormitory washing machine site, opens in a new tab)",
  );
  await expect(card.getByTestId("wash-help")).toHaveAttribute("href", "https://pralki.ds.pg.edu.pl/en/help");
  await expect(card.getByTestId("wash-help")).toHaveAccessibleName("Full instructions (opens in a new tab)");
});
