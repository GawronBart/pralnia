import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  a1Range,
  columnLetter,
  locateInTabs,
  locateSlot,
  parseCsv,
  parseScheduleRows,
  parseScheduleTab,
  quoteTab,
  scheduleCells,
} from "@shared/sheet";

const fixture = (name: string) => readFileSync(`tests/fixtures/sheet/${name}`, "utf8");
const TODAY = "2026-10-16";
const P1 = "P1 - 2 from WINDOW";
const P2 = "P2 - 2 from the DOOR";

/** Rows the way the Sheets API returns them: trailing empty cells and rows left out. */
function asApiRows(csv: string): string[][] {
  const rows = parseCsv(csv).map((row) => {
    const r = [...row];
    while (r.length && r[r.length - 1] === "") r.pop();
    return r;
  });
  while (rows.length && rows[rows.length - 1].length === 0) rows.pop();
  return rows;
}

describe("A1 notation", () => {
  it("names columns like the sheet", () => {
    expect([0, 4, 25, 26, 27, 51, 52, 701].map(columnLetter)).toEqual(["A", "E", "Z", "AA", "AB", "AZ", "BA", "ZZ"]);
  });

  it("always quotes the tab and doubles quotes inside it", () => {
    expect(quoteTab(P2)).toBe("'P2 - 2 from the DOOR'");
    expect(quoteTab("Grafik Kasi's")).toBe("'Grafik Kasi''s'");
    expect(a1Range(P2, 8, 13)).toBe("'P2 - 2 from the DOOR'!I14");
    expect(a1Range(P2, 8, 13, 15)).toBe("'P2 - 2 from the DOOR'!I14:I16");
  });
});

describe("rows from the Sheets API", () => {
  it("give the same slots as the CSV export", () => {
    for (const [file, tab] of [["p1.csv", P1], ["p2.csv", P2]] as const) {
      const csv = fixture(file);
      expect(parseScheduleRows(asApiRows(csv), tab, TODAY)).toEqual(parseScheduleTab(csv, tab, TODAY));
    }
  });

  it("tolerate missing rows and non-string values", () => {
    const rows: unknown[][] = [[], ["", "", "", "", "nr.3", "nr.4"], ["", "", "Od:", "Do:", "Pn. 12.10"], ["", "", "06:00", "07:00", 715]];
    expect(parseScheduleRows(rows, P2, TODAY).slots).toEqual([
      { date: "2026-10-12", hour: 6, machine: 3, raw: "715", tab: P2 },
    ]);
  });
});

describe("scheduleCells", () => {
  it("lists every hour of every machine and day, free ones included", () => {
    const { cells, dates } = scheduleCells(asApiRows(fixture("p2.csv")), P2, TODAY);
    expect(dates).toHaveLength(14); // two week blocks
    const hours = new Set(cells.map((c) => c.hour));
    expect(cells).toHaveLength(14 * 2 * hours.size);
    // Monday 12.10, 06:00, machine 3: column E, row 10 of the tab.
    expect(cells.find((c) => c.date === "2026-10-12" && c.hour === 6 && c.machine === 3)).toEqual({
      date: "2026-10-12",
      hour: 6,
      machine: 3,
      row: 9,
      col: 4,
      value: "",
    });
    expect(cells.find((c) => c.date === "2026-10-12" && c.hour === 10 && c.machine === 3)?.value).toBe("711");
  });
});

describe("locateSlot", () => {
  const cells = scheduleCells(asApiRows(fixture("p2.csv")), P2, TODAY).cells;

  it("finds one hour", () => {
    expect(locateSlot(cells, P2, { date: "2026-10-12", machine: 3, firstHour: 6, hours: 1 })).toMatchObject({
      ok: true,
      range: "'P2 - 2 from the DOOR'!E10",
    });
  });

  it("finds several hours in a row as one range, with their current values", () => {
    const located = locateSlot(cells, P2, { date: "2026-10-13", machine: 4, firstHour: 13, hours: 3 });
    expect(located.ok && located.range).toBe("'P2 - 2 from the DOOR'!H17:H19");
    expect(located.ok && located.cells.map((c) => c.hour)).toEqual([13, 14, 15]);
  });

  it("returns what is already there, so the caller can refuse an occupied slot", () => {
    const located = locateSlot(cells, P2, { date: "2026-10-12", machine: 3, firstHour: 9, hours: 3 });
    expect(located.ok && located.cells.map((c) => c.value)).toEqual(["", "711", "711"]);
  });

  it("refuses what the sheet does not have", () => {
    expect(locateSlot(cells, P2, { date: "2026-10-26", machine: 3, firstHour: 6, hours: 1 })).toEqual({
      ok: false,
      reason: "not_in_sheet",
    });
    expect(locateSlot(cells, P2, { date: "2026-10-12", machine: 1, firstHour: 6, hours: 1 }).ok).toBe(false);
    const lastHour = Math.max(...cells.map((c) => c.hour));
    expect(locateSlot(cells, P2, { date: "2026-10-12", machine: 3, firstHour: lastHour, hours: 2 })).toEqual({
      ok: false,
      reason: "not_in_sheet",
    });
  });

  it("refuses a day that appears twice (a week copied by mistake)", () => {
    const rows = asApiRows(fixture("p2.csv"));
    const doubled = [...rows, [], ...rows.slice(7)];
    const twice = scheduleCells(doubled, P2, TODAY).cells;
    expect(locateSlot(twice, P2, { date: "2026-10-12", machine: 3, firstHour: 6, hours: 1 })).toEqual({
      ok: false,
      reason: "ambiguous",
    });
  });

  it("refuses hours that are not one under another", () => {
    const rows = [
      ["", "", "", "", "nr.3", "nr.4"],
      ["", "", "Od:", "Do:", "Pn. 12.10"],
      ["", "", "06:00", "07:00"],
      ["", "", "06:30", "07:30"], // not a full hour: skipped by the parser
      ["", "", "07:00", "08:00"],
    ];
    const odd = scheduleCells(rows, P2, TODAY).cells;
    expect(locateSlot(odd, P2, { date: "2026-10-12", machine: 3, firstHour: 6, hours: 2 })).toEqual({
      ok: false,
      reason: "not_consecutive",
    });
  });
});

describe("locateInTabs", () => {
  const tabs = [
    { name: P1, cells: scheduleCells(asApiRows(fixture("p1.csv")), P1, TODAY).cells },
    { name: P2, cells: scheduleCells(asApiRows(fixture("p2.csv")), P2, TODAY).cells },
  ];

  it("picks the tab that has the machine", () => {
    expect(locateInTabs(tabs, { date: "2026-10-12", machine: 2, firstHour: 6, hours: 1 })).toMatchObject({
      ok: true,
      tab: P1,
      range: "'P1 - 2 from WINDOW'!F7",
    });
    expect(locateInTabs(tabs, { date: "2026-10-12", machine: 4, firstHour: 6, hours: 1 })).toMatchObject({ ok: true, tab: P2 });
  });

  it("refuses a machine that is in no tab or in two", () => {
    expect(locateInTabs(tabs, { date: "2026-10-12", machine: 5, firstHour: 6, hours: 1 })).toEqual({
      ok: false,
      reason: "not_in_sheet",
    });
    expect(locateInTabs([...tabs, { name: "P3", cells: tabs[0].cells }], { date: "2026-10-12", machine: 1, firstHour: 6, hours: 1 })).toEqual({
      ok: false,
      reason: "ambiguous",
    });
  });
});
