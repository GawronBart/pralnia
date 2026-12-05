// Used inside Client Components only (the room pickers on /pokoj and /dolacz).
import { useMemo, useState } from "react";
import { normalizeRoom } from "@shared/rooms";
import { fill } from "@/i18n/fill";
import type { Dictionary } from "@/i18n/dictionaries/pl";

export type RoomOption = { code: string; aliases: string[] };

/** Rooms whose code or one of the sheet's names for it (103B1 for 103B) starts with the query. */
export function matchRooms(rooms: RoomOption[], query: string): RoomOption[] {
  const q = normalizeRoom(query);
  if (!q) return rooms;
  return rooms.filter((r) => r.code.startsWith(q) || r.aliases.some((a) => a.startsWith(q)));
}

/**
 * Search and a grid of rooms as radio buttons named "room" (inside the
 * caller's form). The value is always the room's own code.
 */
export function RoomChoice({
  rooms,
  selected,
  onSelect,
  t,
}: {
  rooms: RoomOption[];
  selected: string;
  onSelect: (code: string) => void;
  t: Dictionary["roomPicker"];
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => matchRooms(rooms, query), [rooms, query]);

  return (
    <div className="space-y-4">
      <label className="field">
        <span>{t.search}</span>
        <input
          className="input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.searchPlaceholder}
          inputMode="text"
          autoComplete="off"
        />
      </label>

      <fieldset className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5">
        <legend className="sr-only">{t.legend}</legend>
        {filtered.map((room) => (
          <label
            key={room.code}
            className={`flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-[10px] border px-2 py-2 text-center font-medium tabular-nums transition ${
              selected === room.code
                ? "border-accent bg-accent text-(--accent-contrast)"
                : "border-border bg-surface hover:bg-sunken"
            }`}
          >
            <input
              type="radio"
              name="room"
              value={room.code}
              checked={selected === room.code}
              onChange={() => onSelect(room.code)}
              className="sr-only"
            />
            {room.code}
            {room.aliases.length > 0 && (
              <span className="text-xs font-normal opacity-75">
                {fill(t.aliases, { aliases: room.aliases.join(", ") })}
              </span>
            )}
          </label>
        ))}
      </fieldset>
      {filtered.length === 0 && <p className="muted text-sm">{t.notFound}</p>}
    </div>
  );
}
