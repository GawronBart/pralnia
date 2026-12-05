import type { Metadata } from "next";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { accountLabel } from "@/lib/account-label";
import { createClient } from "@/lib/supabase/server";
import { getRequestTime } from "@/lib/request-time";
import { formatShortDateTime } from "@/lib/format";
import { bookingOver, bookingWhen, warsawNow } from "@/lib/booking-format";
import { pl } from "@/i18n/dictionaries/pl";
import { DeleteBookingForm } from "./delete-booking-form";

export const metadata: Metadata = { title: "Zapisy" };

const STATUS: Record<string, string> = {
  pending: "w trakcie zapisu",
  active: "aktywny",
  cancelled: "wypisany",
  deleted: "usunięty przez admina",
  removed_in_sheet: "usunięty w arkuszu",
  conflict: "konflikt z arkuszem",
  failed: "nieudany",
};

type Row = {
  id: string;
  room_code: string;
  slot_date: string;
  first_hour: number;
  hours: number;
  machine: number;
  status: string;
  created_by: string | null;
  created_at: string;
  ended_at: string | null;
  detail: string | null;
};

export default function AdminBookingsPage() {
  return (
    <Suspense fallback={<p className="muted">Ładowanie...</p>}>
      <Bookings />
    </Suspense>
  );
}

async function Bookings() {
  await requireAdmin();
  const supabase = await createClient();
  const nowMs = getRequestTime();
  const today = warsawNow(nowMs).date;

  const weekAgo = new Date(nowMs - 7 * 24 * 3600_000).toISOString();
  const columns = "id, room_code, slot_date, first_hour, hours, machine, status, created_by, created_at, ended_at, detail";

  const [{ data: upcoming }, { data: changed }, { data: ended }, { data: settings }] = await Promise.all([
    supabase
      .from("bookings")
      .select(columns)
      .in("status", ["pending", "active"])
      .gte("slot_date", today)
      .order("slot_date")
      .order("first_hour")
      .order("machine"),
    supabase
      .from("bookings")
      .select(columns)
      .in("status", ["conflict", "removed_in_sheet"])
      .gte("ended_at", weekAgo)
      .order("ended_at", { ascending: false }),
    supabase
      .from("bookings")
      .select(columns)
      .in("status", ["cancelled", "deleted", "failed"])
      .gte("ended_at", weekAgo)
      .order("ended_at", { ascending: false })
      .limit(30),
    supabase.from("settings").select("bookings_mode").single(),
  ]);

  const ids = [...new Set([...(upcoming ?? []), ...(changed ?? []), ...(ended ?? [])].map((b) => b.created_by))].filter(
    (id): id is string => !!id,
  );
  const { data: people } = ids.length
    ? await supabase.from("profiles").select("id, email, device_no, invite_id").in("id", ids)
    : { data: [] as { id: string; email: string | null; device_no: number; invite_id: string | null }[] };
  // The phone (or account) that made the booking.
  const labelById = new Map((people ?? []).map((p) => [p.id, accountLabel(p)]));

  // Today's bookings stay listed until their last hour is over.
  const now = warsawNow(nowMs);
  const coming = (upcoming ?? []).filter((b) => !bookingOver(b, now));
  const mode = settings?.bookings_mode ?? "off";
  const when = (b: Row) => bookingWhen(pl.bookings.when, b, "pl");
  const who = (b: Row) => (b.created_by ? (labelById.get(b.created_by) ?? "odłączone urządzenie") : "odłączone urządzenie");

  return (
    <div className="space-y-4">
      <p className="notice">
        Zapisy:{" "}
        <strong>{mode === "on" ? "włączone dla wszystkich" : mode === "admins" ? "tylko admini" : "wyłączone"}</strong>{" "}
        (zmiana w Ustawieniach).
      </p>

      <section className="card space-y-3" data-testid="booking-changes">
        <h2 className="panel-title">Zmienione ręcznie w arkuszu (7 dni)</h2>
        {(changed ?? []).length === 0 && <p className="muted text-sm">Brak.</p>}
        <ul className="space-y-2 text-sm">
          {(changed ?? []).map((b) => (
            <li key={b.id} className="space-y-0.5" data-testid="booking-change">
              <p>
                <span className="font-semibold">{b.room_code}</span>, {when(b)}{" "}
                <span className="badge">{STATUS[b.status]}</span>
              </p>
              {b.detail && <p className="muted">{b.detail}</p>}
              <p className="muted text-xs">Zapis: {who(b)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-3" data-testid="upcoming-bookings">
        <h2 className="panel-title">Nadchodzące zapisy ({coming.length})</h2>
        {coming.length === 0 && <p className="muted text-sm">Brak.</p>}
        <ul className="space-y-2 text-sm">
          {coming.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2" data-testid="admin-booking">
              <span>
                <span className="font-semibold">{b.room_code}</span>, {when(b)}
                {b.status !== "active" && <span className="badge ml-2">{STATUS[b.status]}</span>}
                <span className="muted block text-xs">
                  {who(b)}, {formatShortDateTime(b.created_at)}
                </span>
              </span>
              <DeleteBookingForm bookingId={b.id} />
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-3">
        <h2 className="panel-title">Zakończone (7 dni)</h2>
        {(ended ?? []).length === 0 && <p className="muted text-sm">Brak.</p>}
        <ul className="space-y-1.5 text-sm">
          {(ended ?? []).map((b) => (
            <li key={b.id}>
              <span className="font-semibold">{b.room_code}</span>, {when(b)}{" "}
              <span className="badge">{STATUS[b.status]}</span>
              {b.status === "failed" && b.detail && <span className="muted block text-xs">{b.detail}</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
