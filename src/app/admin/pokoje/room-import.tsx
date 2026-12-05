"use client";

import { useActionState, useMemo, useState } from "react";
import { parseRoomList } from "@shared/rooms";
import { importRoomsAction, type FormResult } from "../actions";

type Room = { code: string; active: boolean };

export function RoomImport({ existing }: { existing: Room[] }) {
  const [text, setText] = useState("");
  const [state, formAction, pending] = useActionState<FormResult, FormData>(
    async (prev, formData) => {
      const result = await importRoomsAction(prev, formData);
      if (result.ok) setText("");
      return result;
    },
    {},
  );

  const preview = useMemo(() => {
    const { valid, invalid } = parseRoomList(text);
    const known = new Map(existing.map((r) => [r.code, r.active]));
    return {
      added: valid.filter((c) => !known.has(c)),
      reactivated: valid.filter((c) => known.get(c) === false),
      duplicates: valid.filter((c) => known.get(c) === true),
      invalid,
    };
  }, [text, existing]);

  const changes = preview.added.length + preview.reactivated.length;

  return (
    <form action={formAction} className="space-y-3">
      <label className="field">
        <span>Wklej numery pokoi</span>
        <textarea
          name="rooms"
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="input font-mono"
          placeholder={"101\n215 A\n215b.\n414A1"}
        />
      </label>

      {text.trim() && (
        <div className="space-y-1 text-sm">
          <PreviewRow label="Zostaną dodane" items={preview.added} />
          <PreviewRow label="Zostaną włączone ponownie" items={preview.reactivated} />
          <PreviewRow label="Już są na liście" items={preview.duplicates} muted />
          <PreviewRow label="Niepoprawne, pominięte" items={preview.invalid} danger />
        </div>
      )}

      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice" role="status">{state.ok}</p>}

      <button className="btn-primary" disabled={pending || changes === 0}>
        {pending ? "Zapisuję..." : changes ? `Zapisz (${changes})` : "Brak zmian do zapisania"}
      </button>
    </form>
  );
}

function PreviewRow({
  label,
  items,
  muted,
  danger,
}: {
  label: string;
  items: string[];
  muted?: boolean;
  danger?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <p className={danger ? "text-danger" : muted ? "muted" : ""}>
      <span className="font-medium">
        {label} ({items.length}):
      </span>{" "}
      {items.join(", ")}
    </p>
  );
}
