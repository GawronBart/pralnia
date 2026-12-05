// "Ustaw budzik" and "Dodaj do kalendarza" for a block of the room's hours.
// Pure functions: the page and the /kalendarz route both use them.

/** A block of the room's hours in a row (any machines), as the database gives it. */
export type SlotBlock = {
  /** Warsaw day, YYYY-MM-DD. */
  date: string;
  firstHour: number;
  /** The hour after the block (24 = midnight). */
  endHour: number;
  machines: number[];
  startsAt: number;
  endsAt: number;
};

/** The alarm rings this long before the block starts. */
export const ALARM_LEAD_MINUTES = 10;

/** Hour and minute of the alarm, Warsaw time. */
export function alarmTime(startsAt: number): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(startsAt - ALARM_LEAD_MINUTES * 60_000));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { hour: get("hour"), minute: get("minute") };
}

/** "20261127T130000Z": a moment in UTC for calendar links. */
function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** An event in Google Calendar, filled in (opens the Calendar app on Android). */
export function googleCalendarUrl(title: string, details: string, block: SlotBlock): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${utcStamp(block.startsAt)}/${utcStamp(block.endsAt)}`,
    details,
    ctz: "Europe/Warsaw",
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

/**
 * Android's clock app with an alarm filled in. Chrome opens only apps that allow
 * it from a browser; when the clock app does not, it goes to `fallbackUrl`.
 */
export function alarmIntentUrl(message: string, startsAt: number, fallbackUrl: string): string {
  const { hour, minute } = alarmTime(startsAt);
  return [
    "intent:#Intent",
    "action=android.intent.action.SET_ALARM",
    `i.android.intent.extra.alarm.HOUR=${hour}`,
    `i.android.intent.extra.alarm.MINUTES=${minute}`,
    `S.android.intent.extra.alarm.MESSAGE=${encodeURIComponent(message)}`,
    `S.browser_fallback_url=${encodeURIComponent(fallbackUrl)}`,
    "end",
  ].join(";");
}

// ---------------------------------------------------------------------------
// iCalendar (.ics)
// ---------------------------------------------------------------------------

/** Europe/Warsaw with its summer time, so that every calendar reads the hours right. */
const WARSAW = [
  "BEGIN:VTIMEZONE",
  "TZID:Europe/Warsaw",
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0200",
  "TZNAME:CEST",
  "DTSTART:19700329T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0100",
  "TZNAME:CET",
  "DTSTART:19701025T030000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
];

function escapeText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** Lines of at most 75 octets, continued with a space (RFC 5545). */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  let limit = 75;
  while (bytes(rest) > limit) {
    let cut = limit;
    while (bytes(rest.slice(0, cut)) > limit) cut--;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
    limit = 74; // the leading space counts
  }
  out.push(rest);
  return out.join("\r\n ");
}

/** "20261127T140000": the block's own Warsaw date and hour (24 = midnight of the next day). */
function localStamp(date: string, hour: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + Math.floor(hour / 24));
  return `${day.toISOString().slice(0, 10).replace(/-/g, "")}T${String(hour % 24).padStart(2, "0")}0000`;
}

export type IcsTexts = {
  title: string;
  /** Alarm 15 minutes before. */
  startAlarm: string;
  /** Alarm when the block ends. */
  endAlarm: string;
};

/** A calendar file with the block and two alarms: 15 minutes before and at the end. */
export function buildIcs(block: SlotBlock, room: string, t: IcsTexts, now: number): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Pralnia DS3//PL",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...WARSAW,
    "BEGIN:VEVENT",
    `UID:${room}-${block.date}-${block.firstHour}@pralnia-ds3`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART;TZID=Europe/Warsaw:${localStamp(block.date, block.firstHour)}`,
    `DTEND;TZID=Europe/Warsaw:${localStamp(block.date, block.endHour)}`,
    `SUMMARY:${escapeText(t.title)}`,
    "LOCATION:Pralnia DS3",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeText(t.startAlarm)}`,
    "TRIGGER:-PT15M",
    "END:VALARM",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeText(t.endAlarm)}`,
    "TRIGGER;RELATED=END:PT0M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
