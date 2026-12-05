import { describe, expect, it } from "vitest";
import {
  formatDuration,
  formatShortDateTime,
  hoursInputToMinutes,
  hoursListInput,
  parseHoursList,
  plural,
  minutesToHoursInput,
} from "@/lib/format";
import { isStudentEmail } from "@/lib/email";

describe("hoursInputToMinutes", () => {
  it.each([
    ["12", 720],
    ["1.5", 90],
    ["1,5", 90],
    [" 0.05 ", 3],
    ["0.001", 1],
  ])("%j -> %i", (raw, minutes) => {
    expect(hoursInputToMinutes(raw)).toBe(minutes);
  });

  it.each(["", "0", "-1", "abc", "1h"])("rejects %j", (raw) => {
    expect(hoursInputToMinutes(raw)).toBeNull();
  });
});

describe("parseHoursList (gaps between reminders)", () => {
  it.each([
    ["12; 3; 10", [720, 180, 600]],
    ["12 3 10", [720, 180, 600]],
    ["12;3;1,5", [720, 180, 90]],
    [" 1.5  0,5 ", [90, 30]],
    ["72", [4320]],
    ["1 1 1 1 1 1 1 1 1 1", Array(10).fill(60)],
  ])("%j", (raw, minutes) => {
    expect(parseHoursList(raw)).toEqual(minutes);
  });

  it.each(["", "  ", "0", "-1", "0,25", "1,75", "72,5", "abc", "12, 3", "1 1 1 1 1 1 1 1 1 1 1"])("rejects %j", (raw) => {
    expect(parseHoursList(raw)).toBeNull();
  });

  it("writes the field back the way it is read", () => {
    expect(hoursListInput([720, 180, 90])).toBe("12; 3; 1,5");
    expect(parseHoursList(hoursListInput([720, 180, 90, 30]))).toEqual([720, 180, 90, 30]);
  });
});

describe("minutesToHoursInput / formatDuration", () => {
  it("round-trips typical values", () => {
    for (const m of [720, 240, 90, 60, 3]) {
      expect(hoursInputToMinutes(minutesToHoursInput(m))).toBe(m);
    }
  });

  it("formats durations", () => {
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(120)).toBe("2 h");
    expect(formatDuration(135)).toBe("2 h 15 min");
  });
});

describe("isStudentEmail (UX mirror of the DB rule)", () => {
  it.each(["s123456@student.pg.edu.pl", " S123456@Student.PG.edu.pl ", "s1@student.pg.edu.pl"])(
    "accepts %j",
    (email) => expect(isStudentEmail(email)).toBe(true),
  );

  it.each([
    "ktos@student.pg.edu.pl",
    "jan.kowalski@student.pg.edu.pl",
    "s@student.pg.edu.pl",
    "s12a34@student.pg.edu.pl",
    "123456@student.pg.edu.pl",
    "s123456@pg.edu.pl",
    "s123456@student.pg.edu.pl.evil.com",
    "s123456@gmail.com",
    "@student.pg.edu.pl",
  ])("rejects %j", (email) => expect(isStudentEmail(email)).toBe(false));
});

describe("formatShortDateTime", () => {
  it("shows day, month and Warsaw time without the year", () => {
    expect(formatShortDateTime("2026-10-17T17:39:00Z")).toBe("17.10, 19:39");
    expect(formatShortDateTime("2026-01-05T08:05:00Z")).toBe("05.01, 09:05");
  });
});

describe("plural", () => {
  it.each([
    [1, "wpis"],
    [2, "wpisy"],
    [4, "wpisy"],
    [5, "wpisów"],
    [12, "wpisów"],
    [14, "wpisów"],
    [22, "wpisy"],
    [144, "wpisy"],
    [149, "wpisów"],
    [0, "wpisów"],
  ])("%i -> %s", (n, word) => {
    expect(plural(n, "wpis", "wpisy", "wpisów")).toBe(word);
  });
});
