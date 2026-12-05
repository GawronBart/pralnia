"use client";

import { useActionState, useId } from "react";
import { adminSetRoomAction, type FormResult } from "../actions";

export function SetRoomForm({ accounts, rooms }: { accounts: string[]; rooms: string[] }) {
  const [state, formAction, pending] = useActionState<FormResult, FormData>(adminSetRoomAction, {});
  const accountList = useId();
  const roomList = useId();

  return (
    <form action={formAction} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <label className="field">
          <span>Telefon (nr) albo e-mail</span>
          <input name="account" list={accountList} className="input" autoComplete="off" required />
          <datalist id={accountList}>
            {accounts.map((e) => (
              <option key={e} value={e} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span>Nowy pokój</span>
          <input name="room" list={roomList} className="input" autoComplete="off" required />
          <datalist id={roomList}>
            {rooms.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>
      </div>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice" role="status">{state.ok}</p>}
      <button className="btn-primary" disabled={pending}>
        {pending ? "Zapisuję..." : "Zmień pokój"}
      </button>
    </form>
  );
}
