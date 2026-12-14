import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireRoom } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { selectAll } from "@/lib/select-all";
import { getRequestTime } from "@/lib/request-time";
import { bookingOver, bookingWhen, byStart, slotEndMs, slotStartMs, warsawNow, weekStart } from "@/lib/booking-format";
import { HideWhenOver } from "@/components/hide-when-over";
import { fill } from "@/i18n/fill";
import { getDictionary, getLocale } from "@/i18n/server";
import { washLinksFrom } from "@/lib/wash-link";
import { ArrowLeft } from "@/components/icons";
import { Loading } from "@/components/loading";
import { PayGuide } from "@/components/pay-guide";
import { toReminderBlock } from "@/lib/slot-reminders";
import { BookingPicker, type PickerDay, type Quota } from "./booking-picker";
import { CancelBookingForm } from "./cancel-booking-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).bookings.title };
}

export default function BookingsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Bookings />
    </Suspense>
  );
}

async function Bookings() {
  const [profile, t, locale] = await Promise.all([requireRoom(), getDictionary(), getLocale()]);
  const b = t.bookings;
  const supabase = await createClient();
  const nowMs = getRequestTime();
  const now = warsawNow(nowMs);

  const { data: settings } = await supabase
    .from("settings")
    .select(
      "bookings_mode, booking_cancel_deadline_minutes, wash_url, wash_help_url, wash_help_url_en, wash_url_machine_1, wash_url_machine_2, wash_url_machine_3, wash_url_machine_4, wash_device_code_1, wash_device_code_2, wash_device_code_3, wash_device_code_4",
    )
    .single();
  const enabled = settings?.bookings_mode === "on" || (settings?.bookings_mode === "admins" && profile.role === "admin");

  const [{ data: columns }, { data: roomBookings }, { data: sheetEntries }, { data: upcomingBlocks }] = await Promise.all([
    supabase
      .from("schedule_columns")
      .select("slot_date, machine, first_hour, last_hour, sheet_tab")
      .gte("slot_date", now.date)
      .order("slot_date")
      .order("machine"),
    supabase
      .from("bookings")
      .select("id, slot_date, first_hour, hours, machine, status, ended_at, created_by")
      .eq("room_code", profile.roomCode)
      .gte("slot_date", now.date)
      .in("status", ["pending", "active", "conflict", "removed_in_sheet", "deleted"])
      .order("slot_date")
      .order("first_hour"),
    // The room's entries made by hand in the sheet (from the last sync), without the app's own.
    supabase.rpc("my_sheet_entries", { from_date: now.date }),
    // The room's coming blocks: the calendar for a new booking.
    supabase.rpc("my_upcoming_blocks"),
  ]);

  const lastDate = columns?.at(-1)?.slot_date ?? now.date;
  const weeks = [...new Set((columns ?? []).map((c) => weekStart(c.slot_date)))];
  const [{ data: taken }, quotas] = await Promise.all([
    // Several weeks of taken hours can pass one page.
    selectAll((from, to) =>
      supabase
        .rpc("booking_grid", { from_date: now.date, to_date: lastDate })
        .order("slot_date")
        .order("hour")
        .order("machine")
        .range(from, to),
    ),
    Promise.all(
      weeks.map(async (week) => {
        const { data } = await supabase.rpc("my_booking_quota", { week_start: week });
        const q = data?.[0];
        return [week, { used: q?.used_washes ?? 0, limit: q?.limit_washes ?? null }] as const;
      }),
    ),
  ]);

  const days = new Map<string, PickerDay>();
  for (const c of columns ?? []) {
    const day = days.get(c.slot_date) ?? { date: c.slot_date, machines: [] };
    day.machines.push({ machine: c.machine, firstHour: c.first_hour, lastHour: c.last_hour, tab: c.sheet_tab });
    days.set(c.slot_date, day);
  }

  const deadline = settings?.booking_cancel_deadline_minutes ?? null;
  // Today's bookings drop off the list once their last hour is over.
  const visible = [
    ...(roomBookings ?? []).map((x) => ({ ...x, fromSheet: false as const })),
    ...(enabled ? (sheetEntries ?? []) : []).map((x) => ({ ...x, fromSheet: true as const })),
  ]
    .filter((x) => !bookingOver(x, now))
    .sort(byStart);
  const washLinks = washLinksFrom(settings, locale);
  // The room's slots that hold: the guide to paying opens for them and marks the machine.
  const washTerms = visible
    .filter((x) => enabled && (x.fromSheet || x.status === "active"))
    .map((x) => ({ start: slotStartMs(x), end: slotEndMs(x), machine: x.machine }));

  return (
    <div className="space-y-10">
      <div className="space-y-5">
        <h1 className="page-title">{b.title}</h1>
        {!enabled ? (
          <p className="muted text-sm">{b.off}</p>
        ) : days.size === 0 ? (
          <p className="muted text-sm">{b.noDays}</p>
        ) : (
          <BookingPicker
            days={[...days.values()]}
            taken={(taken ?? []).map((x) => ({
              date: x.slot_date,
              hour: x.hour,
              machine: x.machine,
              mine: x.mine,
              label: x.label,
            }))}
            quotas={Object.fromEntries(quotas) as Record<string, Quota>}
            now={now}
            room={profile.roomCode}
            locale={locale}
            t={b}
            notificationsT={t.notifications}
            washLinks={washLinks}
            washT={t.wash}
            reminderBlocks={(upcomingBlocks ?? []).map((row) => toReminderBlock(row, t.slotReminders, locale))}
            remindersT={t.slotReminders}
          />
        )}
      </div>

      <section className="space-y-2.5" data-testid="room-bookings">
        <h2 className="section-label">{b.roomHeading}</h2>
        {visible.length === 0 && <p className="muted text-sm">{b.roomEmpty}</p>}
        <ul className={visible.length > 0 ? "divide-y divide-border rounded-[14px] border border-border bg-surface px-4" : ""}>
          {visible.map((x) => {
            if (x.fromSheet) {
              // Only the sheet can change it: no "Wypisz" here.
              return (
                <HideWhenOver key={`sheet-${x.slot_date}-${x.machine}-${x.first_hour}`} endsAt={slotEndMs(x)}>
                  <li className="space-y-0.5 py-3 text-sm" data-testid="room-sheet-entry">
                    <span className="tabular-nums">
                      {bookingWhen(b.when, x, locale)}
                      <span className="badge ml-2">{b.fromSheet}</span>
                    </span>
                    <p className="muted">{b.sheetNote}</p>
                  </li>
                </HideWhenOver>
              );
            }
            const startsMs = slotStartMs(x);
            const cancelBy = deadline === null ? startsMs : startsMs - deadline * 60_000;
            // Only the phone that made the booking cancels it (or an admin, in the panel).
            const mine = x.created_by === profile.id;
            const canCancel = mine && x.status === "active" && nowMs < cancelBy;
            return (
              <HideWhenOver key={x.id} endsAt={slotEndMs(x)}>
              <li className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm" data-testid="room-booking">
                <span className="tabular-nums">
                  {bookingWhen(b.when, x, locale)}
                  {x.status !== "active" && <span className="badge ml-2">{b.status[x.status as keyof typeof b.status]}</span>}
                  {!mine && x.status === "active" && <span className="muted ml-2">{b.otherPhone}</span>}
                  {canCancel && deadline !== null && (
                    <span className="muted ml-2">
                      {fill(b.cancelUntil, { time: dateTime(cancelBy) })}
                    </span>
                  )}
                </span>
                {canCancel && <CancelBookingForm bookingId={x.id} t={b} />}
              </li>
              </HideWhenOver>
            );
          })}
        </ul>
      </section>

      <PayGuide terms={washTerms} links={washLinks} now={nowMs} t={t.payGuide} />

      <p>
        <Link href="/" className="link inline-flex items-center gap-1 text-sm">
          <ArrowLeft />
          {t.common.back}
        </Link>
      </p>
    </div>
  );
}

/** "21.10, 12:00" in Warsaw. */
function dateTime(ms: number): string {
  return new Intl.DateTimeFormat("pl-PL", {
    timeZone: "Europe/Warsaw",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ms));
}
