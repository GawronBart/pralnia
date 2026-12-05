import { describe, expect, it } from "vitest";
import { reminderWhen } from "@/lib/booking-format";

// "Przypomnienie: …" at laundry on the rack; the time itself comes from the
// database (evening_reminders.test.sql), this is how it reads.
const ms = (iso: string) => Date.parse(iso);

describe("when the evening reminder comes", () => {
  it("says today on the same Warsaw day", () => {
    expect(reminderWhen("2026-12-01T18:30:00Z", ms("2026-12-01T10:00:00Z"), "pl", "dziś")).toBe("dziś 19:30");
    expect(reminderWhen("2026-12-01T18:30:00Z", ms("2026-12-01T10:00:00Z"), "en", "today")).toBe("today 19:30");
  });

  it("names the weekday otherwise, also from 23:59 the day before", () => {
    // Monday 30.11, 23:59 in Warsaw (22:59 UTC): the reminder is on Tuesday.
    expect(reminderWhen("2026-12-01T18:30:00Z", ms("2026-11-30T22:59:00Z"), "pl", "dziś")).toBe("wt. 19:30");
    expect(reminderWhen("2026-12-01T18:30:00Z", ms("2026-11-30T22:59:00Z"), "en", "today")).toBe("Tue 19:30");
  });

  it("keeps 19:30 across the change of time", () => {
    // Sunday 29.03.2026 is the first day of summer time: 19:30 is 17:30 UTC.
    expect(reminderWhen("2026-03-29T17:30:00Z", ms("2026-03-28T12:00:00Z"), "pl", "dziś")).toBe("niedz. 19:30");
    // Sunday 25.10.2026 is the first day of winter time: 19:30 is 18:30 UTC.
    expect(reminderWhen("2026-10-25T18:30:00Z", ms("2026-10-25T08:00:00Z"), "en", "today")).toBe("today 19:30");
  });
});
