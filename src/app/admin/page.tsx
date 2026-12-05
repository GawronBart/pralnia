import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "@/components/icons";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { accountLabel } from "@/lib/account-label";
import { createClient } from "@/lib/supabase/server";
import { selectAll } from "@/lib/select-all";
import { getRequestTime } from "@/lib/request-time";
import { formatDateTime, formatShortDateTime, formatSlot, plural } from "@/lib/format";
import { resolveReportAction } from "@/app/actions/drying";
import { Elapsed } from "@/components/elapsed";
import { addDays, mondayOf, shortDate } from "@/lib/week";
import { localDate } from "@shared/sheet";

export const metadata: Metadata = { title: "Panel admina" };

export default function AdminOverviewPage() {
  return (
    <Suspense fallback={<p className="muted">Ładowanie...</p>}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  await requireAdmin();
  const supabase = await createClient();
  const thisMonday = mondayOf(localDate(new Date(getRequestTime())));
  const [
    { data: profiles },
    { data: rooms },
    { data: active },
    { data: reports },
    { data: dispatches },
    { data: violations },
    { count: openIssues },
  ] = await Promise.all([
      selectAll((from, to) => supabase.from("profiles").select("id, email, room_code, device_no, invite_id").order("id").range(from, to)),
      selectAll((from, to) => supabase.from("rooms").select("code, active").order("code").range(from, to)),
      selectAll((from, to) =>
        supabase
          .from("drying_sessions")
          .select("id, room_code, started_at, photo_path, slot:schedule_slots(slot_date, hour, machine)")
          .is("collected_at", null)
          .order("started_at")
          .order("id")
          .range(from, to),
      ),
      supabase
        .from("still_hanging_reports")
        .select(
          "id, reported_at, note, photo_path, reported_by, session:drying_sessions(id, room_code, started_at, collected_at, collected_photo_path, photo_path)",
        )
        .is("resolved_at", null)
        .order("reported_at"),
      // Reminders and escalations of entries still on the rack.
      selectAll((from, to) =>
        supabase
          .from("notification_dispatches")
          .select(
            "session_id, kind, created_at, deliveries:notification_deliveries(channel, status), session:drying_sessions!inner(collected_at)",
          )
          .in("kind", ["reminder", "escalation"])
          .is("session.collected_at", null)
          .order("created_at")
          .order("id")
          .range(from, to),
      ),
      // Limits: previous and current week, days of both weeks.
      supabase.rpc("admin_limit_violations", {
        from_date: addDays(thisMonday, -7),
        to_date: addDays(thisMonday, 6),
      }),
      supabase
        .from("sheet_issues")
        .select("normalized_value", { count: "exact", head: true })
        .is("resolved_at", null)
        .neq("kind", "segment"),
    ]);
  const serverNow = getRequestTime();

  type History = { reminders: number; last: string | null; escalated: boolean; push: number; email: number; failed: number };
  const history = new Map<string, History>();
  for (const d of dispatches ?? []) {
    if (!d.session_id) continue;
    const h = history.get(d.session_id) ?? { reminders: 0, last: null, escalated: false, push: 0, email: 0, failed: 0 };
    if (d.kind === "reminder") {
      h.reminders++;
      h.last = d.created_at;
    } else {
      h.escalated = true;
    }
    for (const delivery of d.deliveries ?? []) {
      if (delivery.status === "failed") h.failed++;
      else if (delivery.channel === "push") h.push++;
      else h.email++;
    }
    history.set(d.session_id, h);
  }
  // Late: the first evening reminder's time has passed.
  const { data: reminderTimes } = (active ?? []).length
    ? await supabase.rpc("collect_reminders", { session_ids: (active ?? []).map((s) => s.id) })
    : { data: [] };
  const pastFirst = new Set((reminderTimes ?? []).filter((r) => r.first_passed).map((r) => r.session_id));
  const late = (active ?? [])
    .filter((s) => pastFirst.has(s.id))
    .reverse();

  const today = localDate(new Date(getRequestTime()));
  const weekAgo = new Date(getRequestTime() - 7 * 24 * 3600_000).toISOString();
  const [{ count: upcomingBookings }, { count: changedBookings }] = await Promise.all([
    supabase
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("status", "active")
      .gte("slot_date", today),
    supabase
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .in("status", ["conflict", "removed_in_sheet"])
      .gte("ended_at", weekAgo),
  ]);

  const users = profiles ?? [];
  const labelById = new Map(users.map((u) => [u.id, accountLabel(u)]));
  const withoutRoom = users.filter((u) => !u.room_code).length;
  const activeRooms = (rooms ?? []).filter((r) => r.active).length;
  const activeList = active ?? [];
  const openReports = reports ?? [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Na suszarce" value={activeList.length} />
        <Stat label="Spóźnione" value={late.length} />
        <Stat label="Zgłoszenia" value={openReports.length} />
        <Stat label="Bez pokoju" value={withoutRoom} />
      </div>

      <section className="card space-y-3">
        <h2 className="panel-title">Spóźnione pranie</h2>
        {late.length === 0 && <p className="muted text-sm">Nikt się nie spóźnia.</p>}
        <ul className="divide-y divide-border">
          {late.map((s) => {
            const h = history.get(s.id);
            return (
              <li key={s.id} className="space-y-0.5 py-2 text-sm" data-testid="late-session" data-session-id={s.id}>
                <p>
                  <span className="font-semibold">Pokój {s.room_code}</span>,{" "}
                  <Elapsed startedAt={s.started_at} serverNow={serverNow} />
                  {h?.escalated && <span className="badge ml-2 text-danger">zgłoszone adminom</span>}
                </p>
                <p className="muted">
                  {h
                    ? `${h.reminders} ${plural(h.reminders, "przypomnienie", "przypomnienia", "przypomnień")}${h.last ? `, ostatnie ${formatShortDateTime(h.last)}` : ""}, push ${h.push}, mail ${h.email}${h.failed ? `, nieudane ${h.failed}` : ""}`
                    : "Jeszcze bez przypomnienia."}
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card space-y-3">
        <h2 className="panel-title">Zgłoszenia „Pranie dalej wisi”</h2>
        {openReports.length === 0 && <p className="muted text-sm">Brak otwartych zgłoszeń.</p>}
        {openReports.map((r) => (
          <article
            key={r.id}
            className="space-y-2 border-t border-border pt-3"
            data-testid="report"
            data-session-id={r.session?.id}
          >
            <p className="text-sm">
              <span className="font-semibold">Pokój {r.session?.room_code}</span>
              <span className="muted">
                , zabrane {r.session?.collected_at ? formatDateTime(r.session.collected_at) : "-"},
                zgłoszenie {formatDateTime(r.reported_at)} od{" "}
                {(r.reported_by && labelById.get(r.reported_by)) ?? "usuniętego konta"}
              </span>
            </p>
            {r.note && <p className="text-sm">„{r.note}”</p>}
            {/* Photos of the laundry and the rack only from before they were dropped (deleted after 7 days). */}
            {(r.photo_path || r.session?.photo_path || r.session?.collected_photo_path) && (
              <div className="grid grid-cols-3 gap-2">
                {r.photo_path && <Photo src={`/zdjecie/zgloszenie/${r.id}`} label="zgłoszenie" />}
                {r.session?.photo_path && <Photo src={`/zdjecie/pranie/${r.session.id}`} label="pranie" />}
                {r.session?.collected_photo_path && <Photo src={`/zdjecie/puste/${r.session.id}`} label="puste miejsce" />}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <form action={resolveReportAction}>
                <input type="hidden" name="report_id" value={r.id} />
                <input type="hidden" name="resolution" value="reopened" />
                <button className="btn-small">Przywróć wpis (dalej wisi)</button>
              </form>
              <form action={resolveReportAction}>
                <input type="hidden" name="report_id" value={r.id} />
                <input type="hidden" name="resolution" value="dismissed" />
                <button className="btn-small">Odrzuć</button>
              </form>
            </div>
          </article>
        ))}
      </section>

      <section className="card space-y-3">
        <h2 className="panel-title">Aktywne prania na suszarce</h2>
        {activeList.length === 0 && <p className="muted text-sm">Suszarka jest pusta.</p>}
        <ul className="space-y-3">
          {activeList.map((s) => (
            <li key={s.id} className="flex gap-3" data-testid="admin-active-session" data-session-id={s.id}>
              {s.photo_path && (
                <div className="w-24 shrink-0">
                  <Photo src={`/zdjecie/pranie/${s.id}`} label="pranie" />
                </div>
              )}
              <div className="min-w-0 text-sm">
                <p className="font-semibold">Pokój {s.room_code}</p>
                <p>
                  <Elapsed startedAt={s.started_at} serverNow={serverNow} />{" "}
                  <span className="muted">od {formatDateTime(s.started_at)}</span>
                </p>
                <p className="muted">
                  {s.slot ? formatSlot(s.slot) : <span className="badge">bez slotu w grafiku</span>}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-3">
        <h2 className="panel-title">Przekroczenia limitu prania</h2>
        <p className="muted text-sm">
          Poprzedni i bieżący tydzień.
        </p>
        {(violations ?? []).length === 0 && <p className="muted text-sm">Brak przekroczeń.</p>}
        <ul className="divide-y divide-border text-sm">
          {(violations ?? []).map((v) => (
            <li
              key={`${v.room_code}-${v.week_start}`}
              className="py-2"
              data-testid="limit-violation"
            >
              <span className="font-semibold">Pokój {v.room_code}</span>, tydzień{" "}
              {shortDate(v.week_start)}-{shortDate(addDays(v.week_start, 6))}:{" "}
              <span className="font-semibold text-danger">{v.washes} prań</span>{" "}
              <span className="muted">(limit {v.limit_washes})</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-2 text-sm" data-testid="bookings-summary">
        <h2 className="panel-title">Zapisy na pranie</h2>
        <p>
          Nadchodzące: <span className="font-semibold">{upcomingBookings ?? 0}</span>, zmienione ręcznie w
          arkuszu (7 dni): <span className="font-semibold">{changedBookings ?? 0}</span>
        </p>
        <Link href="/admin/zapisy" className="link inline-flex items-center gap-1">
          Zapisy
          <ArrowRight />
        </Link>
      </section>

      <section className="card space-y-2 text-sm">
        <h2 className="panel-title">Grafik</h2>
        <p>
          Do wyjaśnienia: <span className="font-semibold">{openIssues ?? 0}</span>, pokoi: {activeRooms}
        </p>
        <div className="flex gap-4">
          <Link href="/admin/grafik" className="link inline-flex items-center gap-1">
            Grafik i „do wyjaśnienia”
            <ArrowRight />
          </Link>
          <Link href="/admin/pokoje" className="link inline-flex items-center gap-1">
            Lista pokoi
            <ArrowRight />
          </Link>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="card p-4">
      <p className="section-label text-[0.6875rem]">{label}</p>
      <p className="mt-1 text-[1.75rem] leading-none font-semibold tabular-nums">{value}</p>
    </div>
  );
}

/** A photo kept in the private bucket (until it is deleted after a few days). */
function Photo({ src, label }: { src: string; label: string }) {
  return (
    <a href={src} target="_blank" rel="noreferrer" className="block">
      {/* eslint-disable-next-line @next/next/no-img-element -- auth-checked route */}
      <img src={src} alt={`Zdjęcie: ${label}`} className="aspect-square w-full rounded-[8px] object-cover" />
    </a>
  );
}
