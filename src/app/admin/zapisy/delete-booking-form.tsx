"use client";

import { useActionState, useState } from "react";
import { adminDeleteBookingAction, type FormResult } from "../actions";

/** "Usuń" with one more question: the room is told and its cells in the sheet are cleared. */
export function DeleteBookingForm({ bookingId }: { bookingId: string }) {
  const [state, formAction, pending] = useActionState<FormResult, FormData>(adminDeleteBookingAction, {});
  const [asking, setAsking] = useState(false);

  return (
    <div className="flex flex-col items-end gap-1">
      {asking ? (
        <form action={formAction} className="flex flex-wrap items-center justify-end gap-2">
          <input type="hidden" name="booking_id" value={bookingId} />
          <span>Usunąć zapis? Pokój dostanie powiadomienie.</span>
          <button className="btn-small border-danger text-danger" disabled={pending}>
            {pending ? "Usuwam..." : "Tak, usuń"}
          </button>
          <button type="button" className="btn-small" disabled={pending} onClick={() => setAsking(false)}>
            Anuluj
          </button>
        </form>
      ) : (
        <button type="button" className="btn-small" onClick={() => setAsking(true)}>
          Usuń
        </button>
      )}
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
    </div>
  );
}
