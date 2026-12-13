"use client";

import { useActionState, useState } from "react";
import { MAX_INVITE_DAYS, MAX_INVITE_USES } from "@/lib/invites";
import { createInviteAction, type FormResult } from "../actions";

export function CreateInviteForm() {
  const [state, formAction, pending] = useActionState<FormResult, FormData>(createInviteAction, {});
  const [noExpiry, setNoExpiry] = useState(false);
  return (
    // React clears the form after the action: the days field comes back with it.
    <form action={formAction} onReset={() => setNoExpiry(false)} className="space-y-3">
      <div className="grid grid-cols-2 items-end gap-3">
        <label className="field">
          <span>Ważny (dni)</span>
          <input
            name="days"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_INVITE_DAYS}
            defaultValue={7}
            required
            disabled={noExpiry}
            className="input disabled:opacity-50"
          />
        </label>
        <label className="field">
          <span>Limit kont (opcjonalnie)</span>
          <input name="max_uses" type="number" inputMode="numeric" min={1} max={MAX_INVITE_USES} placeholder="bez limitu" className="input" />
        </label>
      </div>
      <div>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            name="no_expiry"
            aria-describedby="no-expiry-hint"
            onChange={(event) => setNoExpiry(event.target.checked)}
            className="size-5"
          />
          Nie wygasa
        </label>
        <p id="no-expiry-hint" className="muted text-xs">
          Na wydruk z kodem QR. Link działa, dopóki go nie wyłączysz.
        </p>
      </div>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice" role="status">{state.ok}</p>}
      <button className="btn-primary" disabled={pending}>
        {pending ? "Tworzę..." : "Utwórz link"}
      </button>
    </form>
  );
}

/** Copies the link; the address stays visible next to it for copying by hand. */
export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-small"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
    >
      <span aria-live="polite">{copied ? "Skopiowano" : "Kopiuj"}</span>
    </button>
  );
}
