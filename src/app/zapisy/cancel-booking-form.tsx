"use client";

import { useActionState, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { cancelBookingAction } from "./actions";

/** "Wypisz", asked once more before it happens (a tap is easy to make by accident). */
export function CancelBookingForm({ bookingId, t }: { bookingId: string; t: Dictionary["bookings"] }) {
  const [state, formAction, pending] = useActionState(cancelBookingAction, {});
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <div className="flex flex-col items-end gap-1">
        <button type="button" className="btn-small" onClick={() => setAsking(true)}>
          {t.cancel}
        </button>
        {state.error && (
          <p className="error" role="alert">
            {state.error}
          </p>
        )}
      </div>
    );
  }
  return (
    <form action={formAction} className="flex flex-wrap items-center justify-end gap-2">
      <input type="hidden" name="booking_id" value={bookingId} />
      <span>{t.cancelConfirm}</span>
      <button className="btn-small border-danger text-danger" disabled={pending}>
        {pending ? t.cancelling : t.cancelYes}
      </button>
      <button type="button" className="btn-small" disabled={pending} onClick={() => setAsking(false)}>
        {t.cancelNo}
      </button>
      {state.error && (
        <p className="error w-full" role="alert">
          {state.error}
        </p>
      )}
    </form>
  );
}
