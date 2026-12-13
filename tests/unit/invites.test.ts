import { describe, expect, it } from "vitest";
import { inviteState, inviteValidity, parseInviteForm } from "@/lib/invites";

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

describe("the new link form", () => {
  it("takes 1 to 730 days", () => {
    expect(parseInviteForm(form({ days: "1", max_uses: "" }))).toEqual({ days: 1, maxUses: null });
    expect(parseInviteForm(form({ days: " 730 ", max_uses: "" }))).toEqual({ days: 730, maxUses: null });
    for (const days of ["731", "0", "-1", "1.5", "", "abc"]) {
      expect(parseInviteForm(form({ days, max_uses: "" }))).toEqual({
        error: "Link może być ważny od 1 do 730 dni. Bez terminu: zaznacz „Nie wygasa”.",
      });
    }
    // A missing field is not "no end date" either.
    expect(parseInviteForm(form({}))).toHaveProperty("error");
  });

  it("takes Nie wygasa as no end date, whatever the days field says", () => {
    expect(parseInviteForm(form({ no_expiry: "on" }))).toEqual({ days: null, maxUses: null });
    expect(parseInviteForm(form({ no_expiry: "on", days: "7", max_uses: "50" }))).toEqual({ days: null, maxUses: 50 });
  });

  it("checks the limit of phones also without an end date", () => {
    for (const max_uses of ["0", "1001", "2.5", "x"]) {
      expect(parseInviteForm(form({ no_expiry: "on", max_uses }))).toEqual({
        error: "Limit użyć: od 1 do 1000 albo puste pole (bez limitu).",
      });
    }
  });
});

describe("a link on the list", () => {
  const now = Date.parse("2026-12-13T12:00:00Z");
  const link = { expires_at: null, disabled_at: null, uses: 0, max_uses: null };

  it("without an end date works until turned off or used up", () => {
    expect(inviteState(link, now)).toEqual({ label: "działa", active: true });
    expect(inviteState({ ...link, disabled_at: "2026-12-13T11:00:00Z" }, now)).toEqual({ label: "wyłączony", active: false });
    expect(inviteState({ ...link, uses: 5, max_uses: 5 }, now)).toEqual({ label: "wykorzystany", active: false });
  });

  it("with an end date works until then", () => {
    expect(inviteState({ ...link, expires_at: "2026-12-13T12:00:01Z" }, now).active).toBe(true);
    expect(inviteState({ ...link, expires_at: "2026-12-13T12:00:00Z" }, now)).toEqual({ label: "wygasł", active: false });
  });

  it("says how long it is valid", () => {
    expect(inviteValidity(null)).toBe("Ważny bez terminu");
    expect(inviteValidity("2028-12-12T12:00:00Z")).toMatch(/^Ważny do 12\.12\.2028/);
  });
});
