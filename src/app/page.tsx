import { Suspense } from "react";
import Link from "next/link";
import { requireRoom } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getRequestTime } from "@/lib/request-time";
import { formatShortDateTime } from "@/lib/format";
import { reminderWhen, bookingOver, bookingWhen, byStart, slotEndMs, slotStartMs, warsawNow } from "@/lib/booking-format";
import { fill } from "@/i18n/fill";
import { getDictionary, getLocale } from "@/i18n/server";
import { CollectLaundryForm, UndoCollectForm } from "@/components/drying-forms";
import { Elapsed } from "@/components/elapsed";
import { HideWhenOver } from "@/components/hide-when-over";
import { ArrowRight } from "@/components/icons";
import { Loading } from "@/components/loading";
import { NotificationsCard } from "@/components/notifications-card";
import { HangPrompt } from "@/components/hang-prompt";
import { WashAndHang } from "@/components/wash-link";
import { SlotReminders } from "@/components/slot-reminders";
import { toReminderBlock } from "@/lib/slot-reminders";
import { machinesText } from "@shared/reminders";

/** How long "Cofnij" is offered after closing an entry (the database enforces it too). */
const UNDO_MINUTES = 15;

export default function HomePage(props: PageProps<"/">) {
  return (
    <Suspense fallback={<Loading />}>
      <Home searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Home({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  // Set after "Wywieszam pranie" (the action redirects here).
  const justHung = (await searchParams).wywieszone === "1";
  const [profile, t, locale] = await Promise.all([requireRoom(), getDictionary(), getLocale()]);
  const supabase = await createClient();
  const serverNow = getRequestTime();
  const now = warsawNow(serverNow);
  const today = now.date;
  const [
    { data: sessions, error },
    { data: recentlyCollected },
    { data: settings },
    { data: nextBookings },
    { data: sheetEntries },
    { data: recentBlocks },
    { data: upcomingBlocks },
  ] = await Promise.all([
    supabase
      .from("drying_sessions")
      .select("id, started_at, from_slot_end")
      .is("collected_at", null)
      .order("started_at", { ascending: false }),
    supabase
      .from("drying_sessions")
      .select("id, collected_at")
      .eq("room_code", profile.roomCode)
      .gte("collected_at", new Date(serverNow - UNDO_MINUTES * 60_000).toISOString())
      .order("collected_at", { ascending: false }),
    supabase
      .from("settings")
      .select(
        "bookings_mode, wash_url, wash_help_url, wash_help_url_en, wash_url_machine_1, wash_url_machine_2, wash_url_machine_3, wash_url_machine_4",
      )
      .single(),
    supabase
      .from("bookings")
      .select("slot_date, first_hour, hours, machine")
      .eq("room_code", profile.roomCode)
      .eq("status", "active")
      .gte("slot_date", today)
      .order("slot_date")
      .order("first_hour")
      .limit(5),
    // The room's entries made by hand in the sheet (from the last sync).
    supabase.rpc("my_sheet_entries", { from_date: today }),
    // Blocks of the room's hours that just ended (or end soon) and nobody hung laundry since.
    supabase.rpc("my_recent_blocks"),
    // The room's coming blocks, for "Ustaw budzik" and "Dodaj do kalendarza".
    supabase.rpc("my_upcoming_blocks"),
  ]);
  const bookings =
    settings?.bookings_mode === "on" || (settings?.bookings_mode === "admins" && profile.role === "admin");
  // Today's bookings that are already over are not "next" any more.
  const upcoming = [
    ...(nextBookings ?? []).map((b) => ({ ...b, fromSheet: false })),
    ...(sheetEntries ?? []).map((e) => ({ ...e, fromSheet: true })),
  ]
    .filter((b) => !bookingOver(b, now))
    .sort(byStart);
  const nextBooking = upcoming[0];
  // The block the next booking belongs to (hours in a row, any machines).
  const nextBlockRow =
    nextBooking &&
    (upcomingBlocks ?? []).find(
      (b) =>
        b.slot_date === nextBooking.slot_date &&
        b.first_hour <= nextBooking.first_hour &&
        nextBooking.first_hour < b.end_hour,
    );
  const nextBlock = nextBlockRow ? toReminderBlock(nextBlockRow, t.slotReminders, locale) : null;
  // "Nastawiam pranie" leads while one of these is on or about to start (only with bookings shown).
  const washTerms = bookings
    ? upcoming.map((b) => ({ start: slotStartMs(b), end: slotEndMs(b), machine: b.machine }))
    : [];
  const washLinks = {
    url: settings?.wash_url ?? null,
    helpUrl: (locale === "en" ? settings?.wash_help_url_en : null) ?? settings?.wash_help_url ?? null,
    machineUrls: [
      settings?.wash_url_machine_1 ?? null,
      settings?.wash_url_machine_2 ?? null,
      settings?.wash_url_machine_3 ?? null,
      settings?.wash_url_machine_4 ?? null,
    ],
  };

  // One filled button per screen: "Pranie zabrane" while laundry hangs, otherwise "Wywieszam pranie".
  const hanging = (sessions?.length ?? 0) > 0;
  // When each hanging laundry's next evening reminder comes.
  const { data: reminders } = sessions?.length
    ? await supabase.rpc("collect_reminders", { session_ids: sessions.map((s) => s.id) })
    : { data: [] };
  const reminderAt = new Map((reminders ?? []).map((r) => [r.session_id, r.next_at]));
  const hangBlocks = (recentBlocks ?? []).map((b) => {
    const machines = machinesText(b.machines, locale);
    return {
      endsAt: Date.parse(b.ends_at),
      hideAt: Date.parse(b.hide_at),
      text: fill(t.home.hangPromptEnded, {
        machines: machines.charAt(0).toUpperCase() + machines.slice(1),
        end: `${String(b.end_hour % 24).padStart(2, "0")}:00`,
      }),
    };
  });

  return (
    <div className="space-y-8">
      {/* The room number like the plate on the door. */}
      <section className="flex items-center justify-between gap-4">
        <p className="text-[2.75rem] leading-none font-semibold tracking-tight tabular-nums" data-testid="room-code">
          {profile.roomCode}
        </p>
        <Link href="/profil" className="btn-secondary">
          {t.home.profile}
        </Link>
      </section>

      <HangPrompt blocks={hangBlocks} now={serverNow} title={t.home.hangPromptTitle} t={t.dryingForms} />

      <NotificationsCard
        t={t.notifications}
        compact
        dismissible
        lead={
          justHung
            ? t.notifications.leadHung
            : bookings && nextBooking
              ? fill(t.notifications.leadUpcoming, { when: bookingWhen(t.bookings.when, nextBooking, locale) })
              : undefined
        }
      />

      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight">{t.home.heading}</h2>
          <Link href="/suszarka" className="link inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-sm">
            {t.home.wholeRack}
            <ArrowRight />
          </Link>
        </div>

        {error && <p className="error">{t.home.loadError}</p>}
        {sessions?.length === 0 && (
          <p className="muted rounded-[14px] border border-dashed border-border-strong px-4 py-5 text-sm">
            {t.home.empty}
          </p>
        )}

        {sessions?.map((s) => (
          <article
            key={s.id}
            className="overflow-hidden rounded-[14px] border border-border bg-surface"
            data-testid="active-session"
            data-session-id={s.id}
          >
            <div className="space-y-5 p-5">
              <div className="space-y-1.5">
                <p className="text-[2.75rem] leading-none font-semibold tracking-tight tabular-nums">
                  <Elapsed startedAt={s.started_at} serverNow={serverNow} />
                </p>
                <p className="muted text-sm tabular-nums" data-testid="hanging-since">
                  {(s.from_slot_end ? t.home.sinceSlotEnd : t.home.since)(formatShortDateTime(s.started_at))}
                </p>
                {reminderAt.get(s.id) && (
                  <p className="muted text-sm tabular-nums" data-testid="reminder-at">
                    {fill(t.home.reminderAt, {
                      when: reminderWhen(reminderAt.get(s.id)!, serverNow, locale, t.home.today),
                    })}
                  </p>
                )}
              </div>
              <CollectLaundryForm sessionId={s.id} t={t.dryingForms} />
            </div>
          </article>
        ))}

        {recentlyCollected?.map((s) => (
          <article
            key={s.id}
            className="notice flex items-center justify-between gap-3"
            data-testid="recently-collected"
          >
            <span>{t.home.collectedAt(formatShortDateTime(s.collected_at!))}</span>
            <UndoCollectForm sessionId={s.id} t={t.dryingForms} />
          </article>
        ))}

        <WashAndHang
          terms={washTerms}
          links={washLinks}
          now={serverNow}
          hanging={hanging}
          hangLabel={t.home.hang}
          promptBlocks={hangBlocks}
          t={profile.device ? { ...t.wash, hint: t.wash.hintDevice } : t.wash}
        />
      </section>

      {bookings && (
        <section className="space-y-3 border-t border-border pt-6">
          {nextBooking && (
            // Gone when its last hour ends, also on a page left open.
            <HideWhenOver endsAt={slotEndMs(nextBooking)}>
              <div className="space-y-2.5">
                <p className="text-[0.9375rem] font-medium" data-testid="next-booking">
                  {fill(t.home.nextBooking, {
                    when:
                      bookingWhen(t.bookings.when, nextBooking, locale) +
                      (nextBooking.fromSheet ? ` (${t.bookings.fromSheet})` : ""),
                  })}
                </p>
                {nextBlock && <SlotReminders block={nextBlock} t={t.slotReminders} />}
              </div>
            </HideWhenOver>
          )}
          <Link href="/zapisy" className="btn-secondary w-full">
            {t.home.book}
          </Link>
        </section>
      )}

      {profile.role === "admin" && (
        <p>
          <Link href="/admin" className="link text-sm">
            {t.home.adminPanel}
          </Link>
        </p>
      )}
    </div>
  );
}
