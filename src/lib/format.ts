export const TIME_ZONE = "Europe/Warsaw";

/** 720 -> "12", 90 -> "1.5", 1 -> "0.02" (hours, for admin inputs). */
export function minutesToHoursInput(minutes: number): string {
  return String(Math.round((minutes / 60) * 100) / 100);
}

/**
 * Parses an hours value typed by an admin ("12", "1,5", "0.05") into whole
 * minutes. Returns null for anything that is not a positive number.
 */
export function hoursInputToMinutes(raw: string): number | null {
  const value = Number(raw.trim().replace(",", "."));
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.max(1, Math.round(value * 60));
}

/**
 * Gaps between reminders typed by an admin: hours separated by semicolons or
 * spaces, halves with a comma or a point ("12; 3; 1,5", "12 3 1.5"). Whole and
 * half hours from 0,5 to 72, 1 to 10 of them. Minutes, or null when not valid.
 */
export function parseHoursList(raw: string): number[] | null {
  const parts = raw.split(/[;\s]+/).filter(Boolean);
  if (parts.length < 1 || parts.length > 10) return null;
  const minutes = parts.map((p) => (/^\d+([.,][05])?$/.test(p) ? Math.round(Number(p.replace(",", ".")) * 60) : NaN));
  if (minutes.some((m) => !Number.isFinite(m) || m < 30 || m > 4320)) return null;
  return minutes;
}

/** [720, 180, 90] -> "12; 3; 1,5" (the field of parseHoursList). */
export function hoursListInput(minutes: number[]): string {
  return minutes.map((m) => String(m / 60).replace(".", ",")).join("; ");
}

export { formatDuration } from "@shared/duration";

/** Slot from the schedule: "pon. 16.10, 14:00-15:00, pralka 3". */
export function formatSlot(slot: { slot_date: string; hour: number; machine: number }): string {
  const day = new Intl.DateTimeFormat("pl-PL", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    timeZone: "UTC",
  }).format(new Date(`${slot.slot_date}T00:00:00Z`));
  const pad = (h: number) => `${String(h).padStart(2, "0")}:00`;
  return `${day}, ${pad(slot.hour)}-${pad(slot.hour + 1)}, pralka ${slot.machine}`;
}

export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("pl-PL", { timeZone: TIME_ZONE, timeStyle: "short" }).format(
    new Date(iso),
  );
}

/** "17.10, 19:39": day, month and time, without the year. */
export function formatShortDateTime(iso: string): string {
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat("pl-PL", { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit" }).format(date);
  return `${day}, ${formatTime(iso)}`;
}

/** Polish plural: plural(1, "wpis", "wpisy", "wpisów") = "wpis", 4 -> "wpisy", 5 or 12 -> "wpisów". */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const tens = n % 100;
  const units = n % 10;
  return units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? few : many;
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("pl-PL", {
    timeZone: TIME_ZONE,
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
}
