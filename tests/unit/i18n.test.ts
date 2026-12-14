import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isLocale, safeNextPath } from "@/i18n/config";
import { translateDbMessage } from "@/i18n/db-errors";
import { en } from "@/i18n/dictionaries/en";
import { pl } from "@/i18n/dictionaries/pl";

describe("isLocale", () => {
  it("knows only Polish and English", () => {
    expect(isLocale("pl")).toBe(true);
    expect(isLocale("en")).toBe(true);
    expect(isLocale("de")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});

describe("safeNextPath", () => {
  it("keeps paths inside the app", () => {
    expect(safeNextPath("/login")).toBe("/login");
    expect(safeNextPath("/login?powod=konto-usuniete")).toBe("/login?powod=konto-usuniete");
  });

  it("refuses other sites and junk", () => {
    expect(safeNextPath("//evil.example")).toBe("/witaj");
    expect(safeNextPath("/\\evil.example")).toBe("/witaj");
    expect(safeNextPath("https://evil.example")).toBe("/witaj");
    expect(safeNextPath(null)).toBe("/witaj");
  });

  it("refuses characters browsers drop from URLs (they would turn into //evil)", () => {
    expect(safeNextPath("/\t/evil.example")).toBe("/witaj");
    expect(safeNextPath("/\n/evil.example")).toBe("/witaj");
    expect(safeNextPath("/\r/evil.example")).toBe("/witaj");
    expect(safeNextPath("/%09/evil.example")).toBe("/%09/evil.example"); // encoded: stays a path here
  });
});

/** Every leaf of a dictionary as "path: value" (functions called with a sample). */
function leaves(value: unknown, path = ""): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  if (typeof value === "function") return [[path, String(value("x@student.pg.edu.pl"))]];
  return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
}

describe("dictionaries", () => {
  it("have the same keys in both languages", () => {
    expect(leaves(en).map(([k]) => k)).toEqual(leaves(pl).map(([k]) => k));
  });

  it("have no empty texts", () => {
    for (const [key, text] of [...leaves(pl), ...leaves(en)]) expect(text.trim(), key).not.toBe("");
  });
});

describe("translateDbMessage", () => {
  it("keeps the Polish message and translates it to English", () => {
    expect(translateDbMessage("Ten wpis jest już zamknięty", pl)).toBe("Ten wpis jest już zamknięty");
    expect(translateDbMessage("Ten wpis jest już zamknięty", en)).toBe("This entry is already closed");
  });

  it("carries the value the database put in", () => {
    const message = "Pokój można zmienić raz na 24 h. Następna zmiana: 20.10.2026 14:05.";
    expect(translateDbMessage(message, pl)).toBe(message);
    expect(translateDbMessage(message, en)).toBe("The room can be changed once every 24 h. Next change: 20.10.2026 14:05.");
  });

  it("translates the booking limit message built by booking_limit_problem", () => {
    const week = "Zapis przekracza limit pokoju na tydzień od 26.10: zostało 1 z 3 prań.";
    expect(translateDbMessage(week, pl)).toBe(week);
    expect(translateDbMessage(week, en)).toBe(
      "This booking goes over the room's limit for the week of 26.10: 1 of 3 washes left.",
    );
    // The format() template in the migration has a dictionary entry.
    const sql = readFileSync(path.join(__dirname, "../../supabase/migrations/20261214000000_washes_per_person.sql"), "utf8");
    const templates = [...sql.matchAll(/format\('(Zapis przekracza[^']+)'/g)].map((m) => m[1]);
    expect(templates).toHaveLength(1);
    for (const template of templates) {
      const sample = template.replace(/%s/g, "1");
      expect(translateDbMessage(sample, pl), template).toBe(sample);
    }
  });

  it("returns null for anything else", () => {
    expect(translateDbMessage("Tylko dla admina", en)).toBeNull();
    expect(translateDbMessage("duplicate key value violates unique constraint", en)).toBeNull();
  });

  it("knows every message our SQL functions raise for residents", () => {
    // Admin-only, replaced by a later migration, or shown through another text.
    const notForResidents = new Set([
      "Tylko dla admina",
      "Nieznana decyzja",
      "Zgłoszenie nie istnieje albo jest już rozpatrzone",
      "Ten wpis już zgłosiłeś",
      "Pokój % nie istnieje lub jest nieaktywny",
      "Nieznany język", // the app only sends known languages
      "Link może być ważny od 1 do 60 dni.", // 20261213000000_invite_no_expiry
      "Link może być ważny od 1 do 730 dni.", // create_invite: the admin panel
      "Limit użyć: od 1 do 1000.", // create_invite: the admin panel
      "Konta admina nie można zablokować.", // block_device: the admin panel
      "Nieznany rodzaj powiadomienia", // claim_sheet_dispatch: the reminders function only
      "%", // booking_limit_problem's message, checked below
      "Pokoju nie można usunąć – wybierz inny albo napisz do administratora.", // 20261022000000_punctuation
    ]);
    const dir = path.join(__dirname, "../../supabase/migrations");
    const raised = new Set(
      readdirSync(dir).flatMap((file) =>
        [...readFileSync(path.join(dir, file), "utf8").matchAll(/raise exception\s+'([^']+)'/g)].map((m) => m[1]),
      ),
    );
    expect(raised.size).toBeGreaterThan(10);
    for (const message of raised) {
      if (notForResidents.has(message)) continue;
      const sample = message.replace("%", "20.10.2026 14:05");
      expect(translateDbMessage(sample, pl), message).toBe(sample);
      expect(translateDbMessage(sample, en), message).not.toBeNull();
    }
  });
});
