// Dates and hours of bookings, the same on the server and in the browser
// (fixed time zones, so the booking picker hydrates without differences).
import type { Locale } from "@/i18n/config";
import { fill } from "@/i18n/fill";

const pad = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** "wt. 21.10" / "Tue 21.10" for a YYYY-MM-DD day (dates as everywhere in the app). */
export function bookingDay(date: string, locale: Locale): string {
  const weekday = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "pl-PL", {
    weekday: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
  return `${weekday} ${shortDate(date)}`;
}

/** "14:00-16:00". */
export function bookingHours(firstHour: number, hours: number): string {
  return `${pad(firstHour)}-${pad(firstHour + hours)}`;
}

/** "pralka 3, wt. 21.10, 14:00-16:00" with the dictionary's `when` template. */
export function bookingWhen(
  template: string,
  b: { slot_date: string; first_hour: number; hours: number; machine: number },
  locale: Locale,
): string {
  return fill(template, {
    machine: String(b.machine),
    day: bookingDay(b.slot_date, locale),
    hours: bookingHours(b.first_hour, b.hours),
  });
}

/** "Wykorzystane 4 z 6 prań w tym tygodniu" ("w tygodniu od 21.12" for another week, given by its Monday). */
export function quotaText(
  t: { quotaThisWeek: string; quota: string },
  quota: { used: number; limit: number },
  week: string,
  today: string,
): string {
  return fill(week === weekStart(today) ? t.quotaThisWeek : t.quota, {
    used: String(quota.used),
    limit: String(quota.limit),
    week: shortDate(week),
  });
}

/** "21.10" for a YYYY-MM-DD day. */
export function shortDate(date: string): string {
  const [, month, day] = date.split("-");
  return `${day}.${month}`;
}

/** The Monday of a YYYY-MM-DD day's week. */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Whether a booking's last hour is over (`now` from warsawNow). */
export function bookingOver(b: { slot_date: string; first_hour: number; hours: number }, now: { date: string; hour: number }): boolean {
  return b.slot_date < now.date || (b.slot_date === now.date && b.first_hour + b.hours <= now.hour);
}

/** Warsaw's UTC offset on a day ("+02:00" in summer, "+01:00" in winter). */
export function warsawOffset(date: string): string {
  const noon = new Date(`${date}T12:00:00Z`);
  const local = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", hour: "2-digit", hourCycle: "h23" }).format(noon);
  const hours = Number(local) - 12;
  return `${hours >= 0 ? "+" : "-"}${String(Math.abs(hours)).padStart(2, "0")}:00`;
}

/** When a slot starts, as a timestamp. */
export function slotStartMs(b: { slot_date: string; first_hour: number }): number {
  return Date.parse(`${b.slot_date}T${String(b.first_hour).padStart(2, "0")}:00:00${warsawOffset(b.slot_date)}`);
}

/** When a slot ends (after its last hour), as a timestamp. */
export function slotEndMs(b: { slot_date: string; first_hour: number; hours: number }): number {
  return slotStartMs(b) + b.hours * 3_600_000;
}

/** Earlier slot first: day, then hour, then machine. */
export function byStart(
  a: { slot_date: string; first_hour: number; machine: number },
  b: { slot_date: string; first_hour: number; machine: number },
): number {
  return a.slot_date.localeCompare(b.slot_date) || a.first_hour - b.first_hour || a.machine - b.machine;
}

/** Today's date and the current hour in Warsaw. */
export function warsawNow(ms: number): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

/**
 * When the evening reminder comes: "dziś 19:30" / "today 19:30" on the same
 * day in Warsaw, otherwise "wt. 19:30" / "Tue 19:30".
 */
export function reminderWhen(at: string, nowMs: number, locale: Locale, today: string): string {
  const ms = Date.parse(at);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(ms));
  const { date } = warsawNow(ms);
  if (date === warsawNow(nowMs).date) return `${today} ${time}`;
  const weekday = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "pl-PL", {
    weekday: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
  return `${weekday} ${time}`;
}
