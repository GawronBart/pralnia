// What can be booked, worked out in the browser from data the page loaded once
// (schedule_columns and booking_grid): no request while the person clicks.
// The bookings function still reads the sheet afresh when "Zapisz" is pressed.

export type Column = { machine: number; firstHour: number; lastHour: number; tab: string };
export type Day = { date: string; machines: Column[] };
/** `label`: the room that took the hour, as in the sheet (null: an entry without a room number). */
export type Taken = { date: string; hour: number; machine: number; mine: boolean; label?: string | null };
/** Which machines the person is looking at. */
export type Filter = { kind: "any" } | { kind: "group"; group: string } | { kind: "machine"; machine: number };

export const MAX_HOURS = 18;

/** "P1" from a schedule tab name ("P1 - 2 from WINDOW"), null for anything else. */
export function groupOf(tab: string): string | null {
  const m = tab.match(/^\s*P\s*(\d+)/i);
  return m ? `P${m[1]}` : null;
}

export function matches(column: Column, filter: Filter): boolean {
  if (filter.kind === "any") return true;
  if (filter.kind === "group") return groupOf(column.tab) === filter.group;
  return column.machine === filter.machine;
}

export class Availability {
  private readonly taken = new Map<string, Taken>();

  /** `now`: Warsaw date and hour; hours that have started today are over. */
  constructor(
    taken: Taken[],
    private readonly now: { date: string; hour: number },
  ) {
    for (const t of taken) this.taken.set(`${t.date}|${t.hour}|${t.machine}`, t);
  }

  /** An hour of the day still to come (today's started hours are not shown at all). */
  upcoming(date: string, hour: number): boolean {
    return date > this.now.date || (date === this.now.date && hour > this.now.hour);
  }

  state(date: string, hour: number, column: Column): "free" | "taken" | "mine" | "closed" {
    if (hour < column.firstHour || hour > column.lastHour || !this.upcoming(date, hour)) return "closed";
    const taken = this.taken.get(`${date}|${hour}|${column.machine}`);
    if (taken === undefined) return "free";
    return taken.mine ? "mine" : "taken";
  }

  /** The room that took an hour on a machine, if the sheet says which. */
  label(date: string, hour: number, machine: number): string | null {
    return this.taken.get(`${date}|${hour}|${machine}`)?.label ?? null;
  }

  /** Hours of the day still to come with at least one free machine in the filter. */
  freeHours(day: Day, filter: Filter): number {
    return this.hours(day).filter((h) => day.machines.some((m) => matches(m, filter) && this.state(day.date, h, m) === "free"))
      .length;
  }

  /**
   * The day as a table: the filter's machines as columns, every hour still to
   * come as a row, each cell's state (hours outside a machine's range are "closed").
   */
  grid(day: Day, filter: Filter) {
    const machines = day.machines.filter((m) => matches(m, filter)).sort((a, b) => a.machine - b.machine);
    const rows = this.hours({ date: day.date, machines })
      .filter((h) => this.upcoming(day.date, h))
      .map((hour) => ({
        hour,
        cells: machines.map((column) => ({
          column,
          state: this.state(day.date, hour, column),
          label: this.label(day.date, hour, column.machine),
        })),
      }));
    return { machines, rows };
  }

  /** How many hours in a row are free on one machine from `hour`, within `left` hours of limit. */
  maxHours(date: string, column: Column, hour: number, left: number): number {
    let n = 0;
    while (n < MAX_HOURS && this.state(date, hour + n, column) === "free") n++;
    return Math.min(n, left);
  }

  /** Every hour any machine of the day has, in order. */
  private hours(day: Day): number[] {
    if (day.machines.length === 0) return [];
    const first = Math.min(...day.machines.map((m) => m.firstHour));
    const last = Math.max(...day.machines.map((m) => m.lastHour));
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  }
}
