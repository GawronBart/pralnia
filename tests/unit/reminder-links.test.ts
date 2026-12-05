import { describe, expect, it } from "vitest";
import { alarmIntentUrl, alarmTime, buildIcs, googleCalendarUrl, type SlotBlock } from "@/lib/reminder-links";
import { slotStartMs } from "@/lib/booking-format";

/** A block as the database gives it: Warsaw day and hours. */
function block(date: string, firstHour: number, endHour: number, machines = [1, 3]): SlotBlock {
  const startsAt = slotStartMs({ slot_date: date, first_hour: firstHour });
  return { date, firstHour, endHour, machines, startsAt, endsAt: startsAt + (endHour - firstHour) * 3_600_000 };
}

const texts = {
  title: "Pranie, pralki 1 i 3",
  startAlarm: "Pranie za 15 minut, pralki 1 i 3.",
  endAlarm: "Termin się skończył. Wywieś pranie i kliknij Wywieszam pranie.",
};
const now = Date.UTC(2026, 10, 26, 9, 30);

describe("alarm", () => {
  it("rings 10 minutes before the block, Warsaw time, in summer and in winter", () => {
    expect(alarmTime(block("2026-07-01", 14, 16).startsAt)).toEqual({ hour: 13, minute: 50 });
    expect(alarmTime(block("2026-11-27", 14, 16).startsAt)).toEqual({ hour: 13, minute: 50 });
    expect(alarmTime(block("2026-11-27", 0, 1).startsAt)).toEqual({ hour: 23, minute: 50 });
  });

  it("opens the clock app with the alarm filled in, and the calendar when it cannot", () => {
    const url = alarmIntentUrl("Pranie, pralka 3", block("2026-11-27", 14, 15).startsAt, "https://example.test/x?a=1&b=2");
    expect(url).toBe(
      "intent:#Intent;action=android.intent.action.SET_ALARM;" +
        "i.android.intent.extra.alarm.HOUR=13;i.android.intent.extra.alarm.MINUTES=50;" +
        "S.android.intent.extra.alarm.MESSAGE=Pranie%2C%20pralka%203;" +
        "S.browser_fallback_url=https%3A%2F%2Fexample.test%2Fx%3Fa%3D1%26b%3D2;end",
    );
  });
});

describe("Google Calendar link", () => {
  it("fills in the event in UTC, with the Warsaw time zone", () => {
    const url = new URL(googleCalendarUrl("Pranie, pralki 1 i 3", "Pralnia DS3", block("2026-11-27", 14, 16)));
    expect(url.origin + url.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      action: "TEMPLATE",
      text: "Pranie, pralki 1 i 3",
      dates: "20261127T130000Z/20261127T150000Z",
      details: "Pralnia DS3",
      ctz: "Europe/Warsaw",
    });
  });
});

describe("calendar file", () => {
  const ics = buildIcs(block("2026-11-27", 14, 16), "715A", texts, now);
  const lines = ics.split("\r\n");

  it("has the block's own Warsaw hours and the time zone", () => {
    expect(lines).toContain("DTSTART;TZID=Europe/Warsaw:20261127T140000");
    expect(lines).toContain("DTEND;TZID=Europe/Warsaw:20261127T160000");
    expect(lines).toContain("TZID:Europe/Warsaw");
    expect(lines).toContain("RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU");
    expect(lines).toContain("UID:715A-2026-11-27-14@pralnia-ds3");
    expect(lines).toContain("DTSTAMP:20261126T093000Z");
    expect(lines).toContain("SUMMARY:Pranie\\, pralki 1 i 3");
  });

  it("rings 15 minutes before and when the block ends", () => {
    expect(lines.filter((l) => l === "BEGIN:VALARM")).toHaveLength(2);
    expect(lines).toContain("TRIGGER:-PT15M");
    expect(lines).toContain("TRIGGER;RELATED=END:PT0M");
  });

  it("ends a block at midnight on the next day, also in summer time", () => {
    const late = buildIcs(block("2026-07-01", 22, 24), "715A", texts, now).split("\r\n");
    expect(late).toContain("DTSTART;TZID=Europe/Warsaw:20260701T220000");
    expect(late).toContain("DTEND;TZID=Europe/Warsaw:20260702T000000");
  });

  it("uses CRLF and folds long lines at 75 octets", () => {
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).not.toMatch(/[^\r]\n/);
    const long = buildIcs(block("2026-11-27", 14, 16), "715A", { ...texts, endAlarm: "ź".repeat(60) }, now);
    for (const line of long.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(long).toContain("\r\n ");
  });
});
