"use client";

import { useActionState, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { deleteAccountAction, type DeleteState } from "./actions";

export function DeleteAccountForm({ t }: { t: Dictionary["deleteAccount"] }) {
  const [state, formAction, pending] = useActionState<DeleteState, FormData>(deleteAccountAction, {});
  const [confirm, setConfirm] = useState("");
  const confirmed = confirm.trim().toUpperCase() === t.confirmWord;

  return (
    <form action={formAction} className="space-y-3">
      <p className="text-sm">{t.warning}</p>
      <label className="field">
        <span>
          {t.confirmBefore} <strong>{t.confirmWord}</strong>
          {t.confirmAfter}
        </span>
        <input
          name="confirm"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="off"
          className="input"
        />
      </label>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <button
        className="inline-flex min-h-12 items-center justify-center rounded-[10px] bg-danger px-5 py-3 font-semibold text-(--danger-contrast) transition hover:brightness-110 disabled:opacity-40"
        disabled={!confirmed || pending}
      >
        {pending ? t.deleting : t.button}
      </button>
    </form>
  );
}
