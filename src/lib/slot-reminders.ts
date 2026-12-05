import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { fill } from "@/i18n/fill";
import { machinesText } from "@shared/reminders";
import { googleCalendarUrl, type SlotBlock } from "./reminder-links";

/** A row of my_upcoming_blocks. */
export type UpcomingBlockRow = {
  slot_date: string;
  first_hour: number;
  end_hour: number;
  machines: number[];
  starts_at: string;
  ends_at: string;
};

/** A block with its texts and links, ready for the alarm and calendar buttons. */
export type ReminderBlock = SlotBlock & {
  /** "Pranie, pralki 1 i 3": the alarm's label and the event's title. */
  title: string;
  /** The event in Google Calendar (Android, and where the alarm cannot be set). */
  googleUrl: string;
  /** The .ics file (iPhone and computers). */
  icsUrl: string;
};

const pad = (hour: number) => `${String(hour % 24).padStart(2, "0")}:00`;

export function toReminderBlock(row: UpcomingBlockRow, t: Dictionary["slotReminders"], locale: Locale): ReminderBlock {
  const block: SlotBlock = {
    date: row.slot_date,
    firstHour: row.first_hour,
    endHour: row.end_hour,
    machines: row.machines,
    startsAt: Date.parse(row.starts_at),
    endsAt: Date.parse(row.ends_at),
  };
  const machines = machinesText(row.machines, locale);
  const title = fill(t.title, { machines });
  const details = fill(t.details, { machines, hours: `${pad(row.first_hour)}-${pad(row.end_hour)}` });
  const query = new URLSearchParams({
    d: row.slot_date,
    od: String(row.first_hour),
    do: String(row.end_hour),
    p: row.machines.join(","),
  });
  return { ...block, title, googleUrl: googleCalendarUrl(title, details, block), icsUrl: `/kalendarz?${query}` };
}
