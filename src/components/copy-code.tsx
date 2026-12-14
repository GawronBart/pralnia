"use client";

import type { Dictionary } from "@/i18n/dictionaries/pl";
import { fill } from "@/i18n/fill";
import { Check, Copy } from "./icons";
import { useCopy } from "./use-copy";

/**
 * A machine's device number as a button that copies it. The icon sits next to the
 * number, or under it (`stacked`) where four numbers share a phone's width.
 */
export function CopyCode({
  machine,
  code,
  stacked = false,
  t,
}: {
  machine: number;
  code: string;
  stacked?: boolean;
  t: Pick<Dictionary["wash"], "copy" | "copied" | "copyFailed">;
}) {
  const { result, copy } = useCopy();
  return (
    <span className={`relative ${stacked ? "flex" : "inline-flex"}`}>
      <button
        type="button"
        aria-label={fill(t.copy, { machine: String(machine), code })}
        onClick={() => copy(code)}
        className={`inline-flex items-center justify-center rounded-lg border border-current/45 font-bold in-data-[mine=true]:border-current tabular-nums transition hover:bg-sunken active:translate-y-px ${
          stacked
            ? "min-h-12 w-full flex-col gap-1 py-1.5 text-[0.9375rem] leading-tight break-all min-[360px]:text-lg min-[360px]:leading-tight"
            : // The tap area reaches 44 px without a taller heading.
              "min-h-8 gap-1.5 px-2 after:absolute after:-inset-1.5"
        }`}
      >
        {code}
        {result === "copied" ? <Check /> : <Copy />}
      </button>
      <span
        role="status"
        className={
          result
            ? "pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 rounded-md bg-foreground px-2 py-1 text-xs leading-tight font-semibold whitespace-nowrap text-background"
            : "sr-only"
        }
      >
        {result === "copied" ? t.copied : result === "failed" ? t.copyFailed : ""}
      </span>
    </span>
  );
}
