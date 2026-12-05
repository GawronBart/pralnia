"use client";

import { useEffect, useRef, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { HangLaundryForm } from "./drying-forms";

/** A block of the room's hours: the bar shows from its end until `hideAt`. */
export type PromptBlock = { endsAt: number; hideAt: number; text: string };

function activeAt(blocks: PromptBlock[], now: number): PromptBlock | null {
  return blocks.find((b) => b.endsAt <= now && now < b.hideAt) ?? null;
}

/** The block the bar is about now, kept right on a page left open (a block ends, the time runs out). */
export function useActiveBlock(blocks: PromptBlock[], initialNow: number) {
  const [now, setNow] = useState(initialNow);
  const synced = useRef(false);
  useEffect(() => {
    // First the browser's own clock (the page may be older than this moment), then each change.
    const next = blocks.flatMap((b) => [b.endsAt, b.hideAt]).filter((at) => at > now);
    const at = synced.current ? (next.length ? Math.min(...next) : null) : Date.now();
    if (at === null) return;
    const timer = setTimeout(
      () => {
        synced.current = true;
        setNow(Date.now());
      },
      Math.min(Math.max(0, at - Date.now() + 50), 2_000_000_000),
    );
    return () => clearTimeout(timer);
  }, [blocks, now]);
  return activeAt(blocks, now);
}

/**
 * "Pranie już wywieszone?" on the home page after the room's slot ended, for
 * someone who swiped the notification away. One tap hangs the laundry.
 */
export function HangPrompt({
  blocks,
  now,
  title,
  t,
}: {
  blocks: PromptBlock[];
  now: number;
  title: string;
  t: Dictionary["dryingForms"];
}) {
  const block = useActiveBlock(blocks, now);
  if (!block) return null;
  return (
    <section className="space-y-3 rounded-[14px] bg-(--notice-bg) px-4 py-3.5" data-testid="hang-prompt">
      <div className="space-y-1">
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm">{block.text}</p>
      </div>
      <HangLaundryForm t={t} />
    </section>
  );
}
