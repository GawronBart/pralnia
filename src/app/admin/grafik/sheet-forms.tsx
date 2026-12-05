"use client";

import { useActionState, useId } from "react";
import {
  acceptSheetRoomsAction,
  resolveSheetIssueAction,
  syncSheetNowAction,
  type FormResult,
} from "../actions";

function Feedback({ state }: { state: FormResult }) {
  if (state.error) return <p className="error" role="alert">{state.error}</p>;
  if (state.ok) return <p className="notice" role="status">{state.ok}</p>;
  return null;
}

export function SyncNowForm() {
  const [state, formAction, pending] = useActionState<FormResult, FormData>(syncSheetNowAction, {});
  return (
    <form action={formAction} className="space-y-2">
      <button className="btn-secondary" disabled={pending}>
        {pending ? "Synchronizuję..." : "Synchronizuj teraz"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function IssueActions({
  value,
  suggestions,
  rooms,
  allowIgnore = true,
}: {
  value: string;
  suggestions: string[];
  rooms: string[];
  allowIgnore?: boolean;
}) {
  const [state, formAction, pending] = useActionState<FormResult, FormData>(resolveSheetIssueAction, {});
  const listId = useId();
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="value" value={value} />
      <div className="flex flex-wrap items-center gap-2">
        {suggestions.map((room) => (
          <button key={room} className="btn-small" name="room" value={room} disabled={pending}>
            To {room}
          </button>
        ))}
        <input
          name="room"
          list={listId}
          placeholder="inny pokój"
          aria-label={`Pokój dla „${value}”`}
          className="input w-28 py-1 text-sm"
          autoComplete="off"
        />
        <datalist id={listId}>
          {rooms.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
        <button className="btn-small" name="intent" value="alias" disabled={pending}>
          Przypisz
        </button>
        {allowIgnore && (
          <button className="btn-small" name="intent" value="ignore" formNoValidate disabled={pending}>
            To nie pokój
          </button>
        )}
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function AcceptRoomsForm({ codes }: { codes: string[] }) {
  const [state, formAction, pending] = useActionState<FormResult, FormData>(acceptSheetRoomsAction, {});
  return (
    <form action={formAction} className="space-y-2 rounded-[10px] border border-border p-3">
      <p className="text-sm font-medium">
        Dodać zaznaczone jako nowe pokoje?
      </p>
      <div className="flex flex-wrap gap-2">
        {codes.map((code) => (
          <label key={code} className="badge cursor-pointer gap-1 py-1">
            <input type="checkbox" name="code" value={code} defaultChecked />
            {code}
          </label>
        ))}
      </div>
      <Feedback state={state} />
      <button className="btn-primary" disabled={pending}>
        {pending ? "Dodaję..." : "Dodaj zaznaczone jako pokoje"}
      </button>
    </form>
  );
}
