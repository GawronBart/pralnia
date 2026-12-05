"use client";

import { useActionState, useState } from "react";
import { fill } from "@/i18n/fill";
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { RoomChoice, type RoomOption } from "@/components/room-choice";
import { chooseRoomAction, type RoomState } from "./actions";

export function RoomPicker({
  rooms,
  current,
  t,
}: {
  rooms: RoomOption[];
  current: string | null;
  t: Dictionary["roomPicker"];
}) {
  const [state, formAction, pending] = useActionState<RoomState, FormData>(chooseRoomAction, {});
  const [selected, setSelected] = useState(current ?? "");

  return (
    <form action={formAction} className="space-y-4">
      <RoomChoice rooms={rooms} selected={selected} onSelect={setSelected} t={t} />
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <button className="btn-primary w-full" disabled={!selected || pending}>
        {pending ? t.saving : selected ? fill(t.save, { room: selected }) : t.choose}
      </button>
    </form>
  );
}
