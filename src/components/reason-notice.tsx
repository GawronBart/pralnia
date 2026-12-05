"use client";

import { useSearchParams } from "next/navigation";
import type { Dictionary } from "@/i18n/dictionaries/pl";

type Notices = Dictionary["welcome"]["notices"];

/** Explains why the phone landed on /witaj (logged out, blocked, disconnected). */
export function ReasonNotice({ messages }: { messages: Notices }) {
  const reason = useSearchParams().get("powod");
  const message = reason && reason in messages ? messages[reason as keyof Notices] : undefined;
  return message ? <p className="notice" role="status">{message}</p> : null;
}
