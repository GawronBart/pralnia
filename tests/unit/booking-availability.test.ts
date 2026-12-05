import { describe, expect, it } from "vitest";
import { Availability, groupOf, matches, type Day } from "@/lib/booking-availability";

const P1 = "P1 - 2 from WINDOW";
const P2 = "P2 - 2 from the DOOR";
const col = (machine: number, tab: string, firstHour = 6, lastHour = 23) => ({ machine, firstHour, lastHour, tab });
const day = (date: string): Day => ({ date, machines: [col(1, P1), col(2, P1), col(3, P2), col(4, P2)] });

describe("groups", () => {
  it("come from the tab names", () => {
    expect(groupOf(P1)).toBe("P1");
    expect(groupOf("p 2 – drzwi")).toBe("P2");
    expect(groupOf("Regulamin")).toBeNull();
  });

  it("filter machines", () => {
    expect(matches(col(1, P1), { kind: "any" })).toBe(true);
    expect(matches(col(1, P1), { kind: "group", group: "P1" })).toBe(true);
    expect(matches(col(3, P2), { kind: "group", group: "P1" })).toBe(false);
    expect(matches(col(3, P2), { kind: "machine", machine: 3 })).toBe(true);
    expect(matches(col(4, P2), { kind: "machine", machine: 3 })).toBe(false);
  });
});

describe("Availability", () => {
  const taken = [
    { date: "2026-10-22", hour: 16, machine: 3, mine: false, label: "212A" },
    { date: "2026-10-22", hour: 17, machine: 3, mine: true },
    { date: "2026-10-22", hour: 17, machine: 4, mine: false },
  ];
  const now = { date: "2026-10-21", hour: 20 };
  const a = new Availability(taken, now);

  it("counts free hours of a day for the chosen machines", () => {
    expect(a.freeHours(day("2026-10-22"), { kind: "any" })).toBe(18);
    expect(a.freeHours(day("2026-10-22"), { kind: "group", group: "P2" })).toBe(17); // 17:00 both taken
    expect(a.freeHours(day("2026-10-22"), { kind: "machine", machine: 3 })).toBe(16);
  });

  it("drops today's hours that have started, even taken ones", () => {
    expect(a.freeHours(day("2026-10-21"), { kind: "any" })).toBe(3); // 21, 22, 23
    expect(a.grid(day("2026-10-21"), { kind: "any" }).rows.map((r) => r.hour)).toEqual([21, 22, 23]);
  });

  it("lays the day out as hours x machines of the filter, taken ones included", () => {
    const all = a.grid(day("2026-10-22"), { kind: "any" });
    expect(all.machines.map((m) => m.machine)).toEqual([1, 2, 3, 4]);
    expect(all.rows).toHaveLength(18);
    const p2 = a.grid(day("2026-10-22"), { kind: "group", group: "P2" });
    expect(p2.machines.map((m) => m.machine)).toEqual([3, 4]);
    expect(p2.rows.find((r) => r.hour === 16)?.cells.map((c) => c.state)).toEqual(["taken", "free"]);
    expect(p2.rows.find((r) => r.hour === 17)?.cells.map((c) => c.state)).toEqual(["mine", "taken"]);
    // The room that took an hour, when the sheet says which.
    expect(p2.rows.find((r) => r.hour === 16)?.cells.map((c) => c.label)).toEqual(["212A", null]);
    expect(p2.rows.find((r) => r.hour === 17)?.cells[1].label).toBeNull();
    const one = a.grid(day("2026-10-22"), { kind: "machine", machine: 4 });
    expect(one.machines.map((m) => m.machine)).toEqual([4]);
  });

  it("respects each machine's own hours", () => {
    const mixed: Day = { date: "2026-10-22", machines: [col(1, P1, 8, 10), col(2, P1, 9, 11)] };
    const grid = a.grid(mixed, { kind: "any" });
    expect(grid.rows.map((r) => r.hour)).toEqual([8, 9, 10, 11]);
    expect(grid.rows[0].cells.map((c) => c.state)).toEqual(["free", "closed"]);
    expect(grid.rows[3].cells.map((c) => c.state)).toEqual(["closed", "free"]);
  });

  it("offers hours in a row up to the next taken one and the limit", () => {
    expect(a.maxHours("2026-10-22", col(3, P2), 14, 6)).toBe(2); // 14, 15; 16 taken
    expect(a.maxHours("2026-10-22", col(1, P1), 20, 6)).toBe(4); // until midnight
    expect(a.maxHours("2026-10-22", col(1, P1), 10, 3)).toBe(3); // limit
    expect(a.maxHours("2026-10-22", col(3, P2), 16, 6)).toBe(0);
  });
});
