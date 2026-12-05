"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { inviteTokenFrom } from "@/lib/invite-link";
import type { Dictionary } from "@/i18n/dictionaries/pl";

/** For the app opened from the home screen, which does not share Safari's cookies. */
export function PasteLinkForm({ t }: { t: Dictionary["welcome"] }) {
  const router = useRouter();
  const [error, setError] = useState(false);
  const id = useId();

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const token = inviteTokenFrom(String(new FormData(e.currentTarget).get("link") ?? ""));
        setError(!token);
        if (token) router.push(`/dolacz/${token}`);
      }}
    >
      <label className="field" htmlFor={id}>
        <span>{t.pasteLabel}</span>
      </label>
      <div className="flex gap-2">
        <input id={id} name="link" className="input" inputMode="url" autoComplete="off" required />
        <button className="btn-secondary shrink-0">{t.pasteButton}</button>
      </div>
      {error && (
        <p className="error" role="alert">
          {t.pasteInvalid}
        </p>
      )}
    </form>
  );
}
