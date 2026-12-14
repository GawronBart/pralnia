import { describe, expect, it } from "vitest";
import {
  bookingDay,
  bookingHours,
  bookingOver,
  bookingWhen,
  quotaText,
  shortDate,
  slotEndMs,
  slotStartMs,
  warsawNow,
  weekStart,
} from "@/lib/booking-format";
import { en } from "@/i18n/dictionaries/en";
import { pl } from "@/i18n/dictionaries/pl";

describe("the room's weekly limit", () => {
  it("shows the used washes of the room's own limit, for this week or the one given", () => {
    const [monday, sunday, next] = ["2026-12-14", "2026-12-20", "2026-12-21"];
    expect(quotaText(pl.bookings, { used: 4, limit: 6 }, monday, sunday)).toBe("Wykorzystane 4 z 6 prań w tym tygodniu");
    expect(quotaText(pl.bookings, { used: 0, limit: 3 }, next, sunday)).toBe("Wykorzystane 0 z 3 prań w tygodniu od 21.12");
    expect(quotaText(en.bookings, { used: 4, limit: 6 }, monday, monday)).toBe("4 of 6 washes used this week");
    expect(quotaText(en.bookings, { used: 3, limit: 3 }, next, monday)).toBe("3 of 3 washes used in the week of 21.12");
  });
});

describe("booking dates", () => {
  it("name the day like the rest of the app", () => {
    expect(bookingDay("2026-10-21", "pl")).toBe("śr. 21.10");
    expect(bookingDay("2026-10-21", "en")).toBe("Wed 21.10");
    expect(shortDate("2026-11-01")).toBe("01.11");
  });

  it("give hours up to midnight", () => {
    expect(bookingHours(14, 2)).toBe("14:00-16:00");
    expect(bookingHours(23, 1)).toBe("23:00-24:00");
  });

  it("put a booking into one line in both languages", () => {
    const b = { slot_date: "2026-10-21", first_hour: 14, hours: 2, machine: 3 };
    expect(bookingWhen(pl.bookings.when, b, "pl")).toBe("pralka 3, śr. 21.10, 14:00-16:00");
    expect(bookingWhen(en.bookings.when, b, "en")).toBe("machine 3, Wed 21.10, 14:00-16:00");
  });

  it("start weeks on Monday", () => {
    expect(weekStart("2026-10-21")).toBe("2026-10-19");
    expect(weekStart("2026-10-19")).toBe("2026-10-19");
    expect(weekStart("2026-10-25")).toBe("2026-10-19");
  });

  it("know when a booking is over", () => {
    const b = { slot_date: "2026-10-21", first_hour: 23, hours: 1 };
    expect(bookingOver(b, { date: "2026-10-21", hour: 22 })).toBe(false);
    expect(bookingOver(b, { date: "2026-10-21", hour: 23 })).toBe(false); // still running
    expect(bookingOver({ ...b, first_hour: 20, hours: 2 }, { date: "2026-10-21", hour: 22 })).toBe(true);
    expect(bookingOver(b, { date: "2026-10-22", hour: 0 })).toBe(true);
    expect(bookingOver(b, { date: "2026-10-20", hour: 23 })).toBe(false);
  });

  it("read the Warsaw clock across the time change", () => {
    expect(warsawNow(Date.parse("2026-10-24T22:30:00Z"))).toEqual({ date: "2026-10-25", hour: 0 }); // CEST, +2
    expect(warsawNow(Date.parse("2026-10-25T22:30:00Z"))).toEqual({ date: "2026-10-25", hour: 23 }); // CET, +1
  });
});

describe("slot times", () => {
  it("start and end in Warsaw time, summer and winter", () => {
    // 21.10 is summer time (UTC+2), 2.11 winter time (UTC+1).
    expect(new Date(slotStartMs({ slot_date: "2026-10-21", first_hour: 14 })).toISOString()).toBe("2026-10-21T12:00:00.000Z");
    expect(new Date(slotEndMs({ slot_date: "2026-11-02", first_hour: 23, hours: 1 })).toISOString()).toBe("2026-11-02T23:00:00.000Z");
  });
});
