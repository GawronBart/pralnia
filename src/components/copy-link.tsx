"use client";

import { useCopy } from "./use-copy";

/** Copies `url` to the clipboard and says so for two seconds. */
export function CopyLink({ url, label, copiedLabel }: { url: string; label: string; copiedLabel: string }) {
  const { result, copy } = useCopy();
  return (
    <button type="button" className="btn-small" onClick={() => copy(url)}>
      <span aria-live="polite">{result === "copied" ? copiedLabel : label}</span>
    </button>
  );
}
