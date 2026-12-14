import type { Metadata } from "next";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { selectAll } from "@/lib/select-all";
import { compareRoomCodes } from "@shared/rooms";
import { setRoomActiveAction } from "../actions";
import { RoomImport } from "./room-import";
import { SeatsSelect } from "./seats-select";

export const metadata: Metadata = { title: "Pokoje" };

export default function AdminRoomsPage() {
  return (
    <Suspense fallback={<p className="muted">Ładowanie...</p>}>
      <Rooms />
    </Suspense>
  );
}

async function Rooms() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data: rooms, error }, { data: profiles }] = await Promise.all([
    selectAll((from, to) => supabase.from("rooms").select("code, active, seats").order("code").range(from, to)),
    selectAll((from, to) => supabase.from("profiles").select("room_code").order("id").range(from, to)),
  ]);
  if (error) return <p className="error">Nie udało się wczytać pokoi.</p>;

  const residents = new Map<string, number>();
  for (const p of profiles ?? []) {
    if (p.room_code) residents.set(p.room_code, (residents.get(p.room_code) ?? 0) + 1);
  }
  const list = [...(rooms ?? [])].sort((a, b) => compareRoomCodes(a.code, b.code));

  return (
    <div className="space-y-4">
      <section className="card space-y-3">
        <h2 className="panel-title">Dodaj pokoje</h2>
        <RoomImport existing={list} />
      </section>

      <section className="card space-y-3">
        <h2 className="panel-title">
          Lista pokoi <span className="muted font-normal">({list.length})</span>
        </h2>
        <p className="muted text-sm">
          Limit prań pokoju = liczba osób razy limit na osobę z Ustawień. Nowe pokoje: z literą A 1 osoba, z literą B 2 osoby.
        </p>
        <ul className="divide-y divide-border">
          {list.map((room) => (
            <li key={room.code} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
              <span className="flex items-center gap-2" data-testid="room-row">
                <span className={`font-medium ${room.active ? "" : "muted line-through"}`}>
                  {room.code}
                </span>
                {!room.active && <span className="badge">nieaktywny</span>}
                <span className="muted whitespace-nowrap text-xs" data-testid="room-phones">
                  {residents.get(room.code) ?? 0} tel.
                </span>
              </span>
              <span className="ml-auto flex items-center gap-2">
                <SeatsSelect code={room.code} seats={room.seats} />
                <form action={setRoomActiveAction}>
                  <input type="hidden" name="code" value={room.code} />
                  <input type="hidden" name="active" value={String(!room.active)} />
                  <button className="btn-small">{room.active ? "Wyłącz" : "Włącz"}</button>
                </form>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
