import { requireRoom } from "@/lib/auth";
import { slotStartMs } from "@/lib/booking-format";
import { buildIcs } from "@/lib/reminder-links";
import { fill } from "@/i18n/fill";
import { getDictionary, getLocale } from "@/i18n/server";
import { machinesText } from "@shared/reminders";

/**
 * "Dodaj do kalendarza": the room's block as a calendar file. Served from an
 * address (not made in the page) so that Safari on the iPhone offers "Add to
 * Calendar" instead of saving a file. Nothing is read from the database.
 */
export async function GET(request: Request) {
  const [profile, t, locale] = await Promise.all([requireRoom(), getDictionary(), getLocale()]);
  const q = new URL(request.url).searchParams;
  const date = q.get("d") ?? "";
  const firstHour = Number(q.get("od"));
  const endHour = Number(q.get("do"));
  const machines = (q.get("p") ?? "").split(",").map(Number);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isInteger(firstHour) ||
    !Number.isInteger(endHour) ||
    firstHour < 0 ||
    endHour > 24 ||
    endHour <= firstHour ||
    machines.length === 0 ||
    machines.length > 8 ||
    machines.some((m) => !Number.isInteger(m) || m < 1 || m > 99)
  ) {
    return new Response("Bad request", { status: 400 });
  }

  const startsAt = slotStartMs({ slot_date: date, first_hour: firstHour });
  const block = { date, firstHour, endHour, machines, startsAt, endsAt: startsAt + (endHour - firstHour) * 3_600_000 };
  const s = t.slotReminders;
  const names = machinesText(machines, locale);
  const ics = buildIcs(
    block,
    profile.roomCode,
    { title: fill(s.title, { machines: names }), startAlarm: fill(s.startAlarm, { machines: names }), endAlarm: s.endAlarm },
    Date.now(),
  );
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="pranie-${date}-${firstHour}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
