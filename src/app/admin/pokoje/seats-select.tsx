"use client";

import { useOptimistic, useState, useSyncExternalStore, useTransition } from "react";
import { setRoomSeatsAction, type FormResult } from "../actions";

const never = () => () => {};

/** People living in the room: saved as soon as it is changed. */
export function SeatsSelect({ code, seats }: { code: string; seats: number }) {
  const [shown, setShown] = useOptimistic(seats);
  const [result, setResult] = useState<FormResult>({});
  const [pending, startTransition] = useTransition();
  // Off until the page is live: a change made earlier would show but not be saved.
  const live = useSyncExternalStore(never, () => true, () => false);

  return (
    <span className="flex flex-wrap items-center justify-end gap-x-2">
      {result.error && <span className="error text-xs" role="alert">{result.error}</span>}
      {result.ok && !pending && <span className="muted text-xs" role="status">{result.ok}</span>}
      <select
        aria-label={`Liczba osób w pokoju ${code}`}
        className="input w-auto py-1 text-sm"
        value={shown}
        disabled={pending || !live}
        onChange={(event) => {
          const next = Number(event.target.value);
          startTransition(async () => {
            setShown(next);
            setResult(await setRoomSeatsAction(code, next));
          });
        }}
      >
        <option value={1}>1 osoba</option>
        <option value={2}>2 osoby</option>
      </select>
    </span>
  );
}
