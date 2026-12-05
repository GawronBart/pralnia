// When to remind, and what to say. Pure TypeScript (no imports from npm or
// Deno), unit-tested in tests/unit and used by the "reminders" Edge Function.
import { formatDuration } from "./duration.ts";

export const TIME_ZONE = "Europe/Warsaw";

/**
 * Quiet hours: reminders to collect laundry, escalations, reports to admins and
 * booking changes wait for their end (which reminder is due, with the quiet hours
 * taken into account, the database says: public.reminder_state).
 */
export type QuietHours = {
  /** Local (Europe/Warsaw) "HH:MM" or "HH:MM:SS"; equal values mean no quiet hours. */
  quietHoursStart: string;
  quietHoursEnd: string;
};

const MINUTE = 60_000;

function clockToMinutes(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

/** Minutes since local midnight in the given time zone (handles DST). */
export function localMinutes(now: Date, timeZone = TIME_ZONE): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

/** Night hours; the window may wrap past midnight (23:00–07:00). */
export function isQuietTime(now: Date, settings: QuietHours): boolean {
  const start = clockToMinutes(settings.quietHoursStart);
  const end = clockToMinutes(settings.quietHoursEnd);
  if (start === end) return false;
  const t = localMinutes(now);
  return start < end ? t >= start && t < end : t >= start || t < end;
}

/** When the current quiet hours end (to the minute), or null outside them. */
export function quietEndsAt(now: Date, settings: QuietHours): Date | null {
  if (!isQuietTime(now, settings)) return null;
  const left = (clockToMinutes(settings.quietHoursEnd) - localMinutes(now) + 1440) % 1440;
  const minuteStart = Math.floor(now.getTime() / MINUTE) * MINUTE;
  return new Date(minuteStart + left * MINUTE);
}

export function minutesBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / MINUTE));
}

// ---------------------------------------------------------------------------
// Push endpoints (keep in sync with public.is_allowed_push_endpoint)
// ---------------------------------------------------------------------------

const PUSH_ENDPOINT =
  /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\//;

/** Real push services only; `extraPrefixes` exists for local tests with a mock service. */
export function isAllowedPushEndpoint(endpoint: string, extraPrefixes: string[] = []): boolean {
  return PUSH_ENDPOINT.test(endpoint) || extraPrefixes.some((p) => p && endpoint.startsWith(p));
}

/**
 * How a refused push is logged (notification_deliveries.detail, max 300 chars):
 * the status and the start of the push service's answer, e.g. FCM's 403 "the
 * VAPID credentials … do not correspond to the credentials used to create the
 * subscriptions".
 */
export function pushFailureDetail(status: number, body: string): string {
  const answer = body.replace(/\s+/g, " ").trim().slice(0, 200);
  return (answer ? `HTTP ${status}: ${answer}` : `HTTP ${status}`).slice(0, 300);
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

/** Language of a message (profiles.locale); admin messages are always Polish. */
export type Locale = "pl" | "en";

export type Message = {
  title: string;
  body: string;
  url: string;
  tag: string;
  locale: Locale;
  /** A button in the notification (Android); it opens `url` like a tap. */
  action?: { action: string; title: string };
  /** Stays on screen until tapped or closed (computers; Android keeps it in the tray anyway). */
  requireInteraction?: boolean;
  /** Vibration pattern in ms (where the system lets the page choose it). */
  vibrate?: number[];
};

/** Before a block: a longer buzz than usual. */
export const BEFORE_VIBRATION = [400, 200, 400, 200, 800];

/** Unknown values from the database fall back to Polish. */
export function toLocale(value: unknown): Locale {
  return value === "en" ? "en" : "pl";
}

/**
 * Reminder number `seq` (1 = the first) to collect laundry. The later ones say
 * it is still there; all share the tag, so on the phone a new one replaces the
 * previous one.
 */
export function reminderMessage(
  sessionId: string,
  room: string,
  minutesOnRack: number,
  locale: Locale = "pl",
  seq = 1,
): Message {
  const time = formatDuration(minutesOnRack);
  const again = seq > 1;
  const text =
    locale === "en"
      ? {
          title: again ? "Laundry still on the rack" : "Collect your laundry from the rack",
          body: `Room ${room}'s laundry has been hanging for ${time}. After collecting it, tap “Laundry collected”.`,
        }
      : {
          title: again ? "Pranie nadal wisi na suszarce" : "Zabierz pranie z suszarki",
          body: `Pranie pokoju ${room} wisi już ${time}. Po zabraniu kliknij „Pranie zabrane”.`,
        };
  return { ...text, url: "/", tag: `pranie-${sessionId}`, locale };
}

export function escalationMessage(
  sessionId: string,
  room: string,
  minutesOnRack: number,
  remindersSent: number,
): Message {
  return {
    title: "Pranie wisi za długo",
    body: `Pokój ${room}: pranie wisi ${formatDuration(minutesOnRack)} (przypomnień: ${remindersSent}).`,
    url: "/admin",
    tag: `eskalacja-${sessionId}`,
    locale: "pl",
  };
}

export function reportMessage(reportId: string, room: string, note: string | null): Message {
  return {
    title: "Zgłoszenie: pranie dalej wisi",
    body: note ? `Pokój ${room}: „${note}”` : `Pokój ${room}: wpis zamknięty, a pranie dalej wisi.`,
    url: "/admin",
    tag: `zgloszenie-${reportId}`,
    locale: "pl",
  };
}

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

export type BookingInfo = { bookingId: string; room: string; date: string; firstHour: number; hours: number; machine: number };

const pad = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** "pralka 3, 21.10, 14:00-16:00" / "machine 3, 21.10, 14:00-16:00". */
export function bookingWhen(b: BookingInfo, locale: Locale): string {
  const [, month, day] = b.date.split("-");
  const hours = `${pad(b.firstHour)}-${pad(b.firstHour + b.hours)}`;
  return `${locale === "en" ? "machine" : "pralka"} ${b.machine}, ${day}.${month}, ${hours}`;
}

/** Machines of a block: "pralka 3", "pralki 1 i 3", "pralki 1, 2 i 3" / "machine 3", "machines 1 and 3". */
export function machinesText(machines: number[], locale: Locale): string {
  const [word, words, and] = locale === "en" ? ["machine", "machines", "and"] : ["pralka", "pralki", "i"];
  if (machines.length === 1) return `${word} ${machines[0]}`;
  return `${words} ${machines.slice(0, -1).join(", ")} ${and} ${machines.at(-1)}`;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * A room's hours in a row on one day (bookings made in the app and entries made
 * by hand in the sheet, one or more machines). `endHour` is the hour after the block.
 */
export type BlockInfo = {
  room: string;
  date: string;
  firstHour: number;
  endHour: number;
  machines: number[];
  /** Only entries made by hand in the sheet. */
  fromSheetOnly: boolean;
};

/**
 * One tag per block, before and after: on the phone each notification about a
 * block replaces the previous one instead of piling up (the service worker renotifies).
 */
const blockTag = (b: BlockInfo) => `blok-${b.room}${b.date.replaceAll("-", "")}${b.firstHour}`.replace(/[^A-Za-z0-9-]/g, "");

/** Shortly before a block, to everyone in the room who sees it. */
export function blockReminderMessage(b: BlockInfo, locale: Locale = "pl"): Message {
  const [, month, day] = b.date.split("-");
  const when = `${machinesText(b.machines, locale)}, ${day}.${month}, ${pad(b.firstHour)}-${pad(b.endHour)}`;
  const text =
    locale === "en"
      ? {
          title: "Your room's laundry slot is coming up",
          body: `Room ${b.room}: ${when}${b.fromSheetOnly ? " (from the sheet)" : ""}.`,
        }
      : {
          title: "Zbliża się termin prania Twojego pokoju",
          body: `Pokój ${b.room}: ${when}${b.fromSheetOnly ? " (z arkusza)" : ""}.`,
        };
  return { ...text, url: "/zapisy", tag: blockTag(b), locale, requireInteraction: true, vibrate: BEFORE_VIBRATION };
}

/**
 * After a block: hang the laundry and say so in the app. `seq` 0 is the first
 * one; the last of `max` says it is the last; any in between asks again.
 */
export function afterWashMessage(b: BlockInfo, seq = 0, max = 1, locale: Locale = "pl"): Message {
  const end = pad(b.endHour % 24);
  const machines = capital(machinesText(b.machines, locale));
  const several = b.machines.length > 1;
  const last = seq > 0 && seq >= max - 1;
  const text =
    locale === "en"
      ? seq === 0
        ? { title: "Is your laundry hung up?", body: `${machines}, your slot ended at ${end}. Tap “Hang up laundry”.` }
        : last
          ? {
              title: "Last reminder about your laundry",
              body: `${machines}: your slot ended at ${end}. Take your laundry out and tap “Hang up laundry”.`,
            }
          : {
              title: "Is your laundry still in the machine?",
              body: `${machines} ${several ? "are" : "is"} waiting for the next person. After hanging it up, tap “Hang up laundry”.`,
            }
      : seq === 0
        ? { title: "Pranie już wywieszone?", body: `${machines}, termin skończył się o ${end}. Kliknij „Wywieszam pranie”.` }
        : last
          ? {
              title: "Ostatnie przypomnienie o praniu",
              body: `${machines}: termin skończył się o ${end}. Wyjmij pranie i kliknij „Wywieszam pranie”.`,
            }
          : {
              title: "Pranie nadal w pralce?",
              body: `${machines} ${several ? "czekają" : "czeka"} na następną osobę. Po wywieszeniu kliknij „Wywieszam pranie”.`,
            };
  const action = { action: "hang", title: locale === "en" ? "Hang up laundry" : "Wywieszam pranie" };
  return { ...text, action, url: "/wywieszam", tag: blockTag(b), locale };
}

export type BookingChange = "conflict" | "removed_in_sheet" | "deleted";

/** To the room: the sheet or an admin ended its booking. */
export function bookingChangedMessage(b: BookingInfo, change: BookingChange, locale: Locale = "pl"): Message {
  const when = bookingWhen(b, locale);
  const text =
    locale === "en"
      ? {
          conflict: {
            title: "Your laundry booking was changed in the sheet",
            body: `Room ${b.room}, ${when}: the schedule now has another entry there. Check the schedule.`,
          },
          removed_in_sheet: {
            title: "Your laundry booking was removed from the sheet",
            body: `Room ${b.room}, ${when}: the entry is no longer in the schedule.`,
          },
          deleted: {
            title: "Your laundry booking was removed",
            body: `Room ${b.room}, ${when}: the drying room supervisor removed the booking.`,
          },
        }[change]
      : {
          conflict: {
            title: "Zapis na pranie zmieniony w arkuszu",
            body: `Pokój ${b.room}, ${when}: w grafiku jest teraz w tym miejscu inny wpis. Sprawdź grafik.`,
          },
          removed_in_sheet: {
            title: "Zapis na pranie usunięty z arkusza",
            body: `Pokój ${b.room}, ${when}: wpisu nie ma już w grafiku.`,
          },
          deleted: {
            title: "Zapis na pranie usunięty",
            body: `Pokój ${b.room}, ${when}: zapis został usunięty przez opiekuna suszarni.`,
          },
        }[change];
  return { ...text, url: "/zapisy", tag: `zapis-${b.bookingId}`, locale };
}

/** To admins (Polish, like the admin panel): a booking the sheet changed by hand. */
export function bookingChangedAdminMessage(b: BookingInfo, change: "conflict" | "removed_in_sheet", detail: string | null): Message {
  return {
    title: change === "conflict" ? "Konflikt zapisu z arkuszem" : "Zapis usunięty z arkusza",
    body: `Pokój ${b.room}, ${bookingWhen(b, "pl")}${detail ? `: ${detail}` : ""}`,
    url: "/admin/zapisy",
    tag: `zapis-admin-${b.bookingId}`,
    locale: "pl",
  };
}
