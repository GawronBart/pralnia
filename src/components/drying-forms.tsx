"use client";

import { startTransition, useActionState, useId, useRef, useState } from "react";
import {
  collectLaundryAction,
  hangLaundryAction,
  reportStillHangingAction,
  undoCollectAction,
  type ActionResult,
} from "@/app/actions/drying";
import { PhotoCapture } from "./photo-capture";
import type { Dictionary } from "@/i18n/dictionaries/pl";

type FormTexts = Dictionary["dryingForms"];
type PhotoTexts = Dictionary["photo"];

function Feedback({ state }: { state: ActionResult }) {
  if (state.error) return <p className="error" role="alert">{state.error}</p>;
  if (state.ok) return <p className="notice" role="status">{state.ok}</p>;
  return null;
}

function withPhoto(fields: Record<string, string>, photo: Blob | null) {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  if (photo) formData.set("photo", photo, "zdjecie.jpg");
  return formData;
}

/** One tap: the time comes from the database, no photo. */
export function HangLaundryForm({ t }: { t: FormTexts }) {
  const [state, dispatch, pending] = useActionState(hangLaundryAction, {});

  return (
    <div className="space-y-5">
      <Feedback state={state} />
      <button
        className="btn-primary w-full"
        disabled={pending}
        onClick={() => startTransition(() => dispatch())}
      >
        {pending ? t.saving : t.hang}
      </button>
    </div>
  );
}

export function CollectLaundryForm({
  sessionId,
  primary,
  t,
}: {
  sessionId: string;
  /** Collecting is what the room should do now: the filled button. */
  primary: boolean;
  t: FormTexts;
}) {
  const [state, dispatch, pending] = useActionState(collectLaundryAction, {});
  // A closed entry disappears from the rack: ask first (an accidental tap is easy).
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  function confirm() {
    dialog.current?.close();
    startTransition(() => dispatch(withPhoto({ session_id: sessionId }, null)));
  }

  return (
    <div className="flex flex-col gap-3">
      <Feedback state={state} />
      <button
        ref={opener}
        className={`${primary ? "btn-primary" : "btn-secondary"} w-full`}
        disabled={pending}
        onClick={() => dialog.current?.showModal()}
      >
        {pending ? t.saving : t.collect}
      </button>
      {/* A modal in the middle of the screen over a dimmed, blurred page; Esc closes it (the
          browser's own "cancel") and focus goes back to "Pranie zabrane". */}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => opener.current?.focus()}
        className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-[14px] border border-border bg-surface p-5 text-foreground shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm"
      >
        <p id={titleId} className="text-lg font-semibold">
          {t.collectConfirm}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={() => dialog.current?.close()}>
            {t.cancel}
          </button>
          <button type="button" className="btn-primary" onClick={confirm}>
            {t.collectYes}
          </button>
        </div>
      </dialog>
    </div>
  );
}

/** "Cofnij" next to an entry closed in the last 15 minutes. */
export function UndoCollectForm({ sessionId, t }: { sessionId: string; t: FormTexts }) {
  const [state, formAction, pending] = useActionState(undoCollectAction, {});
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="session_id" value={sessionId} />
      <button className="btn-small" disabled={pending}>
        {pending ? t.undoing : t.undo}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function ReportStillHangingForm({ sessionId, t, photoT }: { sessionId: string; t: FormTexts; photoT: PhotoTexts }) {
  const [state, dispatch, pending] = useActionState(reportStillHangingAction, {});
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [note, setNote] = useState("");

  if (state.ok) return <Feedback state={state} />;
  if (!open) {
    return (
      <button type="button" className="btn-small" onClick={() => setOpen(true)}>
        {t.report}
      </button>
    );
  }
  return (
    <div className="w-full space-y-3 rounded-[10px] border border-border p-3">
      <label className="field">
        <span>{t.reportNote}</span>
        <input
          className="input"
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <PhotoCapture t={photoT} label={t.reportPhoto} onPhoto={setPhoto} />
      <Feedback state={state} />
      <div className="flex gap-2">
        <button
          className="btn-primary"
          disabled={pending}
          onClick={() =>
            startTransition(() => dispatch(withPhoto({ session_id: sessionId, note }, photo)))
          }
        >
          {pending ? t.sending : t.reportSend}
        </button>
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
          {t.cancel}
        </button>
      </div>
    </div>
  );
}
