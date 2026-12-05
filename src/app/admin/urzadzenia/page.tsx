import type { Metadata } from "next";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { selectAll } from "@/lib/select-all";
import { formatDateTime } from "@/lib/format";
import { accountLabel } from "@/lib/account-label";
import { compareRoomCodes } from "@shared/rooms";
import { blockDeviceAction, unblockDeviceAction } from "../actions";
import { SetRoomForm } from "./set-room-form";

export const metadata: Metadata = { title: "Urządzenia" };

const HISTORY_LIMIT = 50;

export default function AdminDevicesPage() {
  return (
    <Suspense fallback={<p className="muted">Ładowanie...</p>}>
      <Devices />
    </Suspense>
  );
}

async function Devices() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data, error }, { data: rooms }, { data: changes }] = await Promise.all([
    selectAll((from, to) =>
      supabase
        .from("profiles")
        .select(
          "id, email, device_no, invite_id, room_code, role, created_at, last_seen_at, blocked_at, invite:invites!profiles_invite_id_fkey(created_at)",
        )
        .order("device_no")
        .range(from, to),
    ),
    selectAll((from, to) => supabase.from("rooms").select("code").eq("active", true).order("code").range(from, to)),
    supabase
      .from("room_changes")
      .select("id, user_id, old_room, new_room, changed_at, changed_by, by_admin")
      .order("changed_at", { ascending: false })
      .limit(HISTORY_LIMIT),
  ]);
  if (error) return <p className="error">Nie udało się wczytać urządzeń.</p>;

  const all = data ?? [];
  const byRoom = (a: (typeof all)[number], b: (typeof all)[number]) =>
    !a.room_code || !b.room_code
      ? a.room_code ? 1 : b.room_code ? -1 : 0
      : compareRoomCodes(a.room_code, b.room_code) || a.device_no - b.device_no;
  const phones = all.filter((p) => p.invite_id !== null).sort(byRoom);
  const accounts = all.filter((p) => p.invite_id === null).sort(byRoom);
  const labelById = new Map(all.map((p) => [p.id, accountLabel(p)]));
  const roomCodes = (rooms ?? []).map((r) => r.code).sort(compareRoomCodes);

  return (
    <div className="space-y-4">
      <section className="card space-y-3">
        <h2 className="panel-title">
          Telefony <span className="muted font-normal">({phones.length})</span>
        </h2>
        <p className="muted text-sm">
          Każdy telefon, który wszedł przez link z grupy. Zablokowany telefon traci dostęp przy następnym otwarciu
          aplikacji i nie dostaje powiadomień. Osoba z ważnym linkiem może wejść jeszcze raz jako nowy telefon, więc
          przy nadużyciu wyłącz też link w Zaproszeniach.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="muted text-xs">
              <tr>
                <th className="py-2 pr-3 font-medium">Nr</th>
                <th className="py-2 pr-3 font-medium">Pokój</th>
                <th className="py-2 pr-3 font-medium">Dołączył</th>
                <th className="py-2 pr-3 font-medium">Ostatnio</th>
                <th className="py-2 pr-3 font-medium">Link z</th>
                <th className="py-2 font-medium" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {phones.map((p) => (
                <tr key={p.id} data-testid="device">
                  <td className="py-2 pr-3 font-medium tabular-nums">{p.device_no}</td>
                  <td className="py-2 pr-3">{p.room_code ?? "-"}</td>
                  <td className="muted py-2 pr-3">{formatDateTime(p.created_at)}</td>
                  <td className="muted py-2 pr-3">{p.last_seen_at ? formatDateTime(p.last_seen_at) : "-"}</td>
                  <td className="muted py-2 pr-3">{p.invite ? formatDateTime(p.invite.created_at) : "-"}</td>
                  <td className="py-2 text-right">
                    <BlockButton id={p.id} blocked={p.blocked_at !== null} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {phones.length === 0 && <p className="muted text-sm">Żaden telefon jeszcze nie dołączył.</p>}
      </section>

      <section className="card space-y-3">
        <h2 className="panel-title">Zmień pokój</h2>
        <p className="muted text-sm">Numer telefonu (np. 17) albo e-mail konta. Bez limitu 24 h.</p>
        <SetRoomForm accounts={all.map(accountLabel)} rooms={roomCodes} />
      </section>

      <section className="card space-y-3">
        <h2 className="panel-title">
          Konta z e-mailem <span className="muted font-normal">({accounts.length})</span>
        </h2>
        <p className="muted text-sm">Opiekunowie i dawne konta PG (działają do wylogowania).</p>
        <ul className="divide-y divide-border text-sm">
          {accounts.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid="account">
              <span className="min-w-0">
                <span className="block truncate font-medium">{p.email}</span>
                <span className="muted text-xs">
                  {p.role === "admin" ? "admin" : "dawne konto PG"}, pokój {p.room_code ?? "-"}, ostatnio{" "}
                  {p.last_seen_at ? formatDateTime(p.last_seen_at) : "-"}
                </span>
              </span>
              {p.role !== "admin" && <BlockButton id={p.id} blocked={p.blocked_at !== null} />}
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-2">
        <h2 className="panel-title">Historia zmian pokoju</h2>
        {(changes ?? []).length === 0 && <p className="muted text-sm">Brak zmian.</p>}
        <ul className="divide-y divide-border text-sm">
          {(changes ?? []).map((c) => (
            <li key={c.id} className="py-2" data-testid="room-change">
              <span className="font-medium">{labelById.get(c.user_id) ?? "usunięte konto"}</span> z{" "}
              {c.old_room ?? "-"} na {c.new_room ?? "-"}
              <span className="muted">
                , {formatDateTime(c.changed_at)},{" "}
                {c.by_admin
                  ? `zmiana przez admina ${(c.changed_by && labelById.get(c.changed_by)) ?? ""}`.trim()
                  : c.old_room
                    ? "zmiana z własnego telefonu"
                    : "pierwszy wybór"}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function BlockButton({ id, blocked }: { id: string; blocked: boolean }) {
  return (
    <form action={blocked ? unblockDeviceAction : blockDeviceAction} className="inline-flex items-center gap-2">
      {blocked && <span className="badge">zablokowany</span>}
      <input type="hidden" name="id" value={id} />
      <button className="btn-small">{blocked ? "Odblokuj" : "Zablokuj urządzenie"}</button>
    </form>
  );
}
