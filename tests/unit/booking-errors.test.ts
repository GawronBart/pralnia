import { describe, expect, it } from "vitest";
import { bookingErrorText, flowResultFrom } from "@/lib/booking-errors";
import { pl } from "@/i18n/dictionaries/pl";
import { en } from "@/i18n/dictionaries/en";

const fallback = pl.bookings.failed;

describe("answers of the bookings function", () => {
  it("a stopped function (the gateway's 503) says bookings are not working, not a general error", () => {
    // What the local gateway answered while the edge runtime container was down.
    const result = flowResultFrom(503, { message: "name resolution failed" });
    expect(result).toEqual({ ok: false, code: "unavailable" });
    expect(bookingErrorText(result, pl, fallback)).toBe("Zapisy chwilowo nie działają. Spróbuj za kilka minut.");
    expect(bookingErrorText(flowResultFrom(502, null), en, en.bookings.failed)).toBe(en.bookings.unavailable);
  });

  it("an expired session asks to reload", () => {
    expect(bookingErrorText(flowResultFrom(401, { msg: "Invalid JWT" }), pl, fallback)).toBe(pl.bookings.reload);
  });

  it("known reasons are shown as they are: the limit, a taken hour, bookings off, the sheet", () => {
    const db = (message: string) => flowResultFrom(200, { ok: false, code: "db", message });
    expect(bookingErrorText(db("Zapis przekracza limit pokoju na tydzień od 30.11: zostało 0 z 3 prań."), en, fallback)).toBe(
      "This booking goes over the room's limit for the week of 30.11: 0 of 3 washes left.",
    );
    expect(bookingErrorText(db("Zapisy są wyłączone"), pl, fallback)).toBe("Zapisy są wyłączone");
    expect(bookingErrorText(db("Ten termin jest już zajęty"), pl, fallback)).toBe("Ten termin jest już zajęty");
    expect(bookingErrorText(flowResultFrom(200, { ok: false, code: "taken" }), pl, fallback)).toBe(pl.bookings.taken);
    expect(bookingErrorText(flowResultFrom(200, { ok: false, code: "sheet_error" }), pl, fallback)).toBe(pl.bookings.sheetError);
  });

  it("only an unknown reason falls back to the general message", () => {
    expect(bookingErrorText(flowResultFrom(200, { ok: false, code: "db", message: "something new" }), pl, fallback)).toBe(fallback);
    expect(flowResultFrom(200, { ok: true, bookingId: "x" })).toEqual({ ok: true, bookingId: "x" });
  });
});
