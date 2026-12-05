"use client";

import { useActionState, useState } from "react";
import { createInviteAction, type FormResult } from "../actions";

export function CreateInviteForm() {
  const [state, formAction, pending] = useActionState<FormResult, FormData>(createInviteAction, {});
  return (
    <form action={formAction} className="space-y-3">
      <div className="grid grid-cols-2 items-end gap-3">
        <label className="field">
          <span>Ważny (dni)</span>
          <input name="days" type="number" inputMode="numeric" min={1} max={60} defaultValue={7} required className="input" />
        </label>
        <label className="field">
          <span>Limit kont (opcjonalnie)</span>
          <input name="max_uses" type="number" inputMode="numeric" min={1} max={1000} placeholder="bez limitu" className="input" />
        </label>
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
