import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "@/components/icons";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { selectAll } from "@/lib/select-all";
import { formatShortDateTime, plural } from "@/lib/format";
import { getRequestTime } from "@/lib/request-time";
import { addDays, mondayOf, shortDate } from "@/lib/week";
import { localDate } from "@shared/sheet";
import { compareRoomCodes, isValidRoomCode } from "@shared/rooms";
import { AcceptRoomsForm, IssueActions, SyncNowForm } from "./sheet-forms";

export const metadata: Metadata = { title: "Grafik" };

const DAY_NAMES = ["Pn", "Wt", "Śr", "Cz", "Pt", "Sb", "Nd"];
const HOURS = Array.from({ length: 18 }, (_, i) => i + 6); // 06–23
const SLOT_CLASS: Record<string, string> = { ok: "", ignored: "muted", segment: "text-accent" };

export default function AdminSchedulePage(props: PageProps<"/admin/grafik">) {
  return (
    <Suspense fallback={<p className="muted">Ładowanie...</p>}>
      <Schedule searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Schedule({ searchParams }: { searchParams: PageProps<"/admin/grafik">["searchParams"] }) {
  await requireAdmin();
  const params = await searchParams;
  const offset = Math.max(-8, Math.min(8, Number(params.tydzien ?? 0) || 0));
  const monday = addDays(mondayOf(localDate(new Date(getRequestTime()))), offset * 7);
  const sunday = addDays(monday, 6);

  const supabase = await createClient();
  const [{ data: runs }, { data: issues }, { data: rooms }, { data: slots }, { data: settings }, { data: profiles }] =
    await Promise.all([
      supabase.from("sheet_sync_runs").select("*").order("started_at", { ascending: false }).limit(1),
      supabase
        .from("sheet_issues")
        .select("normalized_value, example_raw, kind, candidates, occurrences, last_seen")
        .is("resolved_at", null)
        .order("occurrences", { ascending: false }),
      selectAll((from, to) => supabase.from("rooms").select("code").eq("active", true).order("code").range(from, to)),
      supabase
        .from("schedule_slots")
        .select("slot_date, hour, machine, raw_value, room_code, status, segment_rooms")
        .gte("slot_date", monday)
        .lte("slot_date", sunday),
      supabase.from("settings").select("sheet_url").single(),
      selectAll((from, to) =>
        supabase.from("profiles").select("room_code").not("room_code", "is", null).order("id").range(from, to),
      ),
    ]);

  const last = runs?.[0];
  const segments = (issues ?? []).filter((i) => i.kind === "segment");
  const open = (issues ?? []).filter((i) => i.kind !== "segment");
  const accounts = new Map<string, number>();
  for (const p of profiles ?? []) accounts.set(p.room_code!, (accounts.get(p.room_code!) ?? 0) + 1);
  const roomCodes = (rooms ?? []).map((r) => r.code).sort(compareRoomCodes);
  const known = new Set(roomCodes);
  const newRooms = open.filter(
    (i) => i.kind === "unknown" && isValidRoomCode(i.normalized_value) && !known.has(i.normalized_value),
  );
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const byCell = new Map<string, NonNullable<typeof slots>>();
  for (const s of slots ?? []) {
    const k = `${s.slot_date}|${s.hour}`;
    byCell.set(k, [...(byCell.get(k) ?? []), s].sort((a, b) => a.machine - b.machine));
  }

  return (
    <div className="space-y-4">
      <section className="card space-y-3">
        <h2 className="panel-title">Synchronizacja z arkuszem</h2>
        {!settings?.sheet_url && (
          <p className="error">
            Brak linku do arkusza. Ustaw go w <Link href="/admin/ustawienia" className="link">Ustawieniach</Link>.
          </p>
        )}
        {last ? (
          <p className="text-sm" data-testid="sync-status">
            Ostatnio {formatShortDateTime(last.started_at)},{" "}
            {last.status === "ok" && (
              <>
                {last.slots} {plural(last.slots, "wpis", "wpisy", "wpisów")}, do wyjaśnienia: {last.issues}
              </>
            )}
            {last.status === "unchanged" && <>bez zmian</>}
            {last.status === "error" && <span className="text-danger">błąd: {last.error}</span>}
          </p>
        ) : (
          <p className="muted text-sm">Jeszcze nie synchronizowano.</p>
        )}
        <SyncNowForm />
      </section>

      <section className="card space-y-3">
        <h2 className="panel-title">
          Do wyjaśnienia <span className="muted font-normal">({open.length})</span>
        </h2>
        <p className="muted text-sm">
          Wskaż pokój albo oznacz „to nie pokój”. Wybór zapamiętamy.
        </p>
        {newRooms.length > 0 && <AcceptRoomsForm codes={newRooms.map((i) => i.normalized_value)} />}
        <ul className="divide-y divide-border">
          {open.map((i) => (
            <li key={i.normalized_value} className="space-y-2 py-3 text-sm" data-testid="sheet-issue">
              <p>
                <span className="font-mono font-semibold">„{i.example_raw}”</span>{" "}
                <span className="badge">{i.kind === "ambiguous" ? "niejednoznaczny" : "nieznany"}</span>
                <span className="muted">, {i.occurrences}×</span>
              </p>
              {i.kind === "ambiguous" && (
                <p className="muted">Pasuje do: {i.candidates.join(", ")}</p>
              )}
              <IssueActions
                value={i.normalized_value}
                suggestions={i.kind === "ambiguous" ? i.candidates : []}
                rooms={roomCodes}
              />
            </li>
          ))}
        </ul>
        {open.length === 0 && <p className="muted text-sm">Wszystko przypisane.</p>}
      </section>

      {segments.length > 0 && (
        <section className="card space-y-3">
          <h2 className="panel-title">
            Sloty segmentów <span className="muted font-normal">({segments.length})</span>
          </h2>
          <p className="muted text-sm">
            Slot wspólny dla kilku pokoi. Można przypisać go do jednego.
          </p>
          <ul className="divide-y divide-border">
            {segments.map((i) => (
              <li key={i.normalized_value} className="space-y-2 py-3 text-sm" data-testid="sheet-segment">
                <p>
                  <span className="font-mono font-semibold">„{i.example_raw}”</span>{" "}
                  <span className="badge">segment: {i.candidates.join(", ")}</span>
                  <span className="muted">, {i.occurrences}×</span>
                </p>
                <p className="muted" data-testid="segment-accounts">
                  Konta:{" "}
                  {i.candidates
                    .map((room) => {
                      const n = accounts.get(room) ?? 0;
                      return `${room} (${n === 0 ? "brak" : n})`;
                    })
                    .join(", ")}
                </p>
                <IssueActions value={i.normalized_value} suggestions={i.candidates} rooms={roomCodes} allowIgnore={false} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="panel-title">
            Tydzień {shortDate(days[0])}-{shortDate(days[6])}
          </h2>
          <div className="flex gap-2 text-sm">
            <Link href={`/admin/grafik?tydzien=${offset - 1}`} className="btn-small gap-1">
              <ArrowLeft />
              poprzedni
            </Link>
            {offset !== 0 && (
              <Link href="/admin/grafik" className="btn-small">
                bieżący
              </Link>
            )}
            <Link href={`/admin/grafik?tydzien=${offset + 1}`} className="btn-small gap-1">
              następny
              <ArrowRight />
            </Link>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-left text-xs" data-testid="week-grid">
            <thead className="muted">
              <tr>
                <th className="py-1 pr-2 font-medium">Godz.</th>
                {days.map((d, i) => (
                  <th key={d} className="py-1 pr-2 font-medium">
                    {DAY_NAMES[i]} {shortDate(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {HOURS.map((h) => (
                <tr key={h}>
                  <td className="muted py-1 pr-2 tabular-nums">{String(h).padStart(2, "0")}:00</td>
                  {days.map((d) => (
                    <td key={d} className="py-1 pr-2 align-top">
                      {(byCell.get(`${d}|${h}`) ?? []).map((s) => (
                        <span
                          key={s.machine}
                          className={`block whitespace-nowrap ${SLOT_CLASS[s.status] ?? "text-danger"}`}
                          title={`pralka ${s.machine}: „${s.raw_value}”`}
                        >
                          {s.machine}:{" "}
                          {s.room_code ?? (s.status === "segment" ? s.segment_rooms.join("/") : `„${s.raw_value}”`)}
                        </span>
                      ))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted text-xs">
          pralka: pokój
          <br />
          ciemnomorski: segment
          <br />
          czerwony: do wyjaśnienia
          <br />
          szary: pominięte
        </p>
      </section>
    </div>
  );
}
