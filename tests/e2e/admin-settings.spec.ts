import { expect, test } from "@playwright/test";
import { formError, login, psql } from "./helpers";

const TEST_ADMIN = "s000001@student.pg.edu.pl";

test("after a validation error the settings form keeps everything the admin typed", async ({ page }) => {
  const before = psql("select row_to_json(s)::text from settings s");
  await login(page, TEST_ADMIN);
  await page.goto("/admin/ustawienia");
  await page.getByLabel("Zapisy w aplikacji").selectOption("on");
  await page.getByLabel("Limit prań na pokój tygodniowo").fill("5");
  await page.getByLabel("Cisza nocna od").fill("22:30");
  await page.getByLabel("Przypomnienie o godzinie").fill("20:15");
  await page.getByLabel("Kolejne przypomnienia po (h)").fill("12; 3; 1,5");
  await page.getByLabel("Przypomnienie przed praniem (min)").fill("0");
  await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(formError(page)).toContainText("Przypomnienie przed praniem: od 1 do 1440 min");

  await expect(page.getByLabel("Zapisy w aplikacji")).toHaveValue("on");
  await expect(page.getByLabel("Limit prań na pokój tygodniowo")).toHaveValue("5");
  await expect(page.getByLabel("Cisza nocna od")).toHaveValue("22:30");
  await expect(page.getByLabel("Przypomnienie o godzinie")).toHaveValue("20:15");
  await expect(page.getByLabel("Kolejne przypomnienia po (h)")).toHaveValue("12; 3; 1,5");
  await expect(page.getByLabel("Przypomnienie przed praniem (min)")).toHaveValue("0");
  // Nothing was saved; a reload shows the saved settings.
  expect(psql("select row_to_json(s)::text from settings s")).toBe(before);
  await page.reload();
  await expect(page.getByLabel("Przypomnienie przed praniem (min)")).not.toHaveValue("0");
});

test("admin sets the repeats after washing", async ({ page }) => {
  const saved = psql(
    "select after_wash_minutes || ' ' || after_wash_repeat_minutes || ' ' || after_wash_max from settings",
  );
  await login(page, TEST_ADMIN);
  await page.goto("/admin/ustawienia");
  const first = page.getByLabel("Pierwsze „Pranie już wywieszone?” (min po końcu terminu)");
  try {
    await first.fill("0");
    await page.getByLabel("Ponawiaj co (min)").fill("15");
    await page.getByLabel("Najwyżej powiadomień").fill("0");
    // No fallback emails to residents any more (phones have no address).
    await expect(page.getByLabel("Zapasowy mail najwyżej raz na (h)")).toHaveCount(0);
    await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
    await expect(formError(page)).toContainText("Najwyżej powiadomień: od 1 do 10.");

    await page.getByLabel("Najwyżej powiadomień").fill("4");
    await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
    await expect(page.getByRole("status")).toHaveText("Zapisano ustawienia.");
    expect(
      psql("select after_wash_minutes || ' ' || after_wash_repeat_minutes || ' ' || after_wash_max from settings"),
    ).toBe("0 15 4");
  } finally {
    const [a, r, m] = saved.split(" ");
    psql(`update settings set after_wash_minutes = ${a}, after_wash_repeat_minutes = ${r}, after_wash_max = ${m}`);
  }
});
