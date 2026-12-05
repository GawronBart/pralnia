import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  csvExportUrl,
  inferDate,
  matchSlots,
  parseCsv,
  parseDayCell,
  parseScheduleTab,
  parseSheetTabs,
  SCHEDULE_TAB,
  spreadsheetId,
  type ParsedSlot,
} from "@shared/sheet";

const fixture = (name: string) => readFileSync(`tests/fixtures/sheet/${name}`, "utf8");
const TODAY = "2026-10-16";
const key = (s: ParsedSlot) => `${s.date} ${String(s.hour).padStart(2, "0")} nr${s.machine} ${s.raw}`;

describe("parseCsv", () => {
  it("handles quotes, doubled quotes, commas and line breaks inside fields", () => {
    expect(parseCsv('a,"b,c","d ""e""",\r\n"x\ny",z')).toEqual([
      ["a", "b,c", 'd "e"', ""],
      ["x\ny", "z"],
    ]);
  });

  it("drops a byte order mark", () => {
    expect(parseCsv("﻿a,b")).toEqual([["a", "b"]]);
  });
});

describe("spreadsheet address and tabs", () => {
  it("extracts the id and builds the CSV export address", () => {
    const id = spreadsheetId("https://docs.google.com/spreadsheets/d/1ExampleSheetIdForLocalTests_0123456789abcdef/edit?usp=drivesdk");
    expect(id).toBe("1ExampleSheetIdForLocalTests_0123456789abcdef");
    expect(csvExportUrl(id!, "0")).toBe(
      "https://docs.google.com/spreadsheets/d/1ExampleSheetIdForLocalTests_0123456789abcdef/export?format=csv&gid=0",
    );
    expect(spreadsheetId("https://evil.example.com/spreadsheets/d/1ExampleSheetIdForLocalTests_0123456789abcdef")).toBeNull();
  });

  it("lists tabs from the htmlview page and picks P + number ones", () => {
    const tabs = parseSheetTabs(fixture("htmlview.html"));
    expect(tabs.map((t) => t.name)).toEqual([
      "Regulamin",
      "P1 - 2 from WINDOW",
      "P2 - 2 from the DOOR",
      'Próby "stare"',
      "P10 zapas",
    ]);
    expect(tabs.filter((t) => SCHEDULE_TAB.test(t.name)).map((t) => t.gid)).toEqual(["0", "1010578366", "88"]);
  });
});

describe("dates without a year", () => {
  it.each([
    ["Pn. 12.10", "2026-10-12"],
    ["Śr. 14.10", "2026-10-14"],
    ["sr 14.10.", "2026-10-14"],
    ["Nd. 25.10", "2026-10-25"],
    ["Pt. 1.1.2027", "2027-01-01"],
  ])("%s -> %s", (cell, iso) => expect(parseDayCell(cell, TODAY)).toBe(iso));

  it("picks the closest year around New Year", () => {
    expect(inferDate(29, 12, "2027-01-03")).toBe("2026-12-29");
    expect(inferDate(4, 1, "2026-12-30")).toBe("2027-01-04");
  });

  it("rejects impossible dates and non-date cells", () => {
    expect(inferDate(31, 2, TODAY)).toBeNull();
    expect(parseDayCell("Od:", TODAY)).toBeNull();
    expect(parseDayCell("Opiekun pralni", TODAY)).toBeNull();
  });
});

describe("parseScheduleTab (P2, machines 3 and 4)", () => {
  const { slots, warnings } = parseScheduleTab(fixture("p2.csv"), "P2", TODAY);
  const keys = slots.map(key);

  it("reads every filled cell of every week block, and nothing else", () => {
    expect(slots).toHaveLength(22);
    expect(warnings).toEqual([]);
    expect(keys).toContain("2026-10-17 06 nr3 714A1");
    expect(keys).toContain("2026-10-14 08 nr3 701b");
    expect(keys).toContain("2026-10-12 10 nr3 711");
    expect(keys).toContain("2026-10-14 12 nr4 702B.");
    expect(keys).toContain("2026-10-12 19 nr4 704");
    // 23:00–24:00 and the second (newer) week.
    expect(keys).toContain("2026-10-13 23 nr3 703a2");
    expect(keys).toContain("2026-10-25 23 nr3 716a");
  });

  it("lists every day of every block, also the empty ones", () => {
    const { dates } = parseScheduleTab(fixture("p2.csv"), "P2", TODAY);
    expect(dates).toHaveLength(14);
    expect(dates[0]).toBe("2026-10-12");
    expect(dates).toContain("2026-10-19"); // second week has no entries until Sunday
    expect(dates.at(-1)).toBe("2026-10-25");
  });

  it("counts a room on both machines as two slots", () => {
    expect(keys.filter((k) => k.endsWith("705A"))).toHaveLength(6);
  });

  it("ignores notes, the keeper's name and stray values outside the grid", () => {
    const raw = slots.map((s) => s.raw);
    expect(raw.some((r) => /Opiekun|UWAGA/i.test(r))).toBe(false);
    expect(raw).not.toContain("31");
    expect(raw).not.toContain("307");
  });

  it("trims cells", () => {
    expect(slots.every((s) => s.raw === s.raw.trim())).toBe(true);
  });
});

describe("parseScheduleTab (P1, machines 1 and 2, multi-line note)", () => {
  const { slots } = parseScheduleTab(fixture("p1.csv"), "P1", TODAY);

  it("reads the block below a multi-line quoted note", () => {
    expect(slots.map(key)).toEqual([
      "2026-10-15 11 nr1 716b2",
      "2026-10-17 11 nr1 712b",
      "2026-10-12 15 nr1 705a",
      "2026-10-12 16 nr1 705a",
      "2026-10-16 16 nr1 712b",
      "2026-10-12 17 nr1 705a",
      "2026-10-13 17 nr1 711B",
      "2026-10-16 17 nr1 712b",
      "2026-10-13 20 nr1 702 B",
    ]);
  });
});

describe("matchSlots", () => {
  const rooms = new Set(["701B", "702B", "703A2", "704A", "704B", "705A", "711B", "712B", "714A1", "716A"]);
  const p2 = parseScheduleTab(fixture("p2.csv"), "P2", TODAY).slots;

  it("matches normalized rooms and lists only really unclear values", () => {
    const { slots, issues } = matchSlots(p2, rooms, new Map());
    expect(slots.filter((s) => s.status === "ok")).toHaveLength(20);
    expect(slots.find((s) => s.raw === "702B.")?.roomCode).toBe("702B");
    expect(slots.find((s) => s.raw === "703a2")?.roomCode).toBe("703A2");
    // "711" -> the only room 711B; "ss" is not a room number at all.
    expect(slots.filter((s) => s.normalized === "711").every((s) => s.roomCode === "711B")).toBe(true);
    expect(slots.find((s) => s.raw === "ss")).toMatchObject({ status: "ignored", roomCode: null });
    expect(issues).toEqual([
      { normalized: "704", exampleRaw: "704", kind: "segment", candidates: ["704A", "704B"], occurrences: 1 },
    ]);
  });

  it("treats a value matching several rooms as a slot of the whole segment", () => {
    const { slots, unclear } = matchSlots(p2, rooms, new Map());
    expect(slots.find((s) => s.normalized === "704")).toMatchObject({
      status: "segment",
      roomCode: null,
      segmentRooms: ["704A", "704B"],
    });
    expect(slots.filter((s) => s.status !== "segment").every((s) => s.segmentRooms.length === 0)).toBe(true);
    // A segment is not "do wyjaśnienia".
    expect(unclear).toBe(0);
  });

  it("reports unknown room numbers but not values without digits", () => {
    const slot = p2[0];
    const { slots, issues } = matchSlots(
      [
        { ...slot, hour: 6, raw: "999" },
        { ...slot, hour: 7, raw: "awaria" },
        { ...slot, hour: 8, raw: " - " },
      ],
      rooms,
      new Map(),
    );
    expect(slots.map((s) => s.status)).toEqual(["unknown", "ignored"]);
    expect(issues.map((i) => i.normalized)).toEqual(["999"]);
    expect(matchSlots([{ ...slot, raw: "999" }], rooms, new Map()).unclear).toBe(1);
  });

  it("uses aliases chosen by the admin, also for values without digits", () => {
    const { slots, issues } = matchSlots(p2, rooms, new Map([["704", "704B"], ["SS", "701B"]]));
    expect(slots.filter((s) => s.normalized === "704").every((s) => s.roomCode === "704B")).toBe(true);
    expect(slots.find((s) => s.raw === "ss")?.roomCode).toBe("701B");
    expect(issues).toEqual([]);
  });

  it("drops duplicates of the same slot (first one wins)", () => {
    const twice = [...p2, { ...p2[0], raw: "999" }];
    const { slots, duplicates } = matchSlots(twice, rooms, new Map());
    expect(duplicates).toBe(1);
    expect(slots).toHaveLength(22);
  });
});
