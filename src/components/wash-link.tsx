"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { fill } from "@/i18n/fill";
import { nextWashChange, washTarget, type WashLinks, type WashTarget, type WashTerm } from "@/lib/wash-link";
import { ExternalLink } from "./icons";
import { useActiveBlock, type PromptBlock } from "./hang-prompt";

type Texts = Dictionary["wash"];

/** The button's state, kept right also on a page left open (a slot starts or ends). */
function useWashTarget(terms: WashTerm[], links: WashLinks, initialNow: number) {
  const [now, setNow] = useState(initialNow);
  const synced = useRef(false);
  useEffect(() => {
    // First the browser's own clock (the page may be older than this moment), then each change.
    const at = synced.current ? nextWashChange(terms, now) : Date.now();
    if (at === null) return;
    const wait = Math.min(Math.max(0, at - Date.now() + 50), 2_000_000_000);
    const timer = setTimeout(() => {
      synced.current = true;
      setNow(Date.now());
    }, wait);
    return () => clearTimeout(timer);
  }, [terms, now]);
  return washTarget(terms, links, now);
}

/**
 * "Nastawiam pranie": a plain link to the dormitory washing machine site, in a
 * new tab; during the room's slot with the machine's device number below it.
 */
function WashButton({
  target: { url, primary, machine, code },
  helpUrl,
  t,
}: {
  target: WashTarget & { url: string };
  helpUrl: string | null;
  t: Texts;
}) {
  return (
    <div className="space-y-2" data-testid="wash">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className={`${primary ? "btn-primary" : "btn-secondary"} w-full gap-2`}
        data-testid="wash-link"
        data-primary={primary}
      >
        {t.button}
        <ExternalLink />
        <span className="sr-only"> {t.buttonSr}</span>
      </a>
      {machine !== null && code && (
        <p className="text-sm font-medium tabular-nums" data-testid="wash-device">
          {fill(t.device, { machine: String(machine), code })}
        </p>
      )}
      <p className="muted text-sm">
        {t.hint}{" "}
        {helpUrl && (
          <a
            href={helpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="link inline-flex items-center gap-1"
            data-testid="wash-help"
          >
            {t.help}
            <ExternalLink small />
            <span className="sr-only"> {t.helpSr}</span>
          </a>
        )}
      </p>
    </div>
  );
}

/** After a booking (/zapisy): the main button when the booked slot is on or about to start. */
export function WashLink({
  terms,
  links,
  now,
  t,
}: {
  terms: WashTerm[];
  links: WashLinks;
  now: number;
  t: Texts;
}) {
  const target = useWashTarget(terms, links, now);
  if (!target.url) return null;
  return <WashButton target={{ ...target, url: target.url }} helpUrl={links.helpUrl} t={t} />;
}

/**
 * Home: "Nastawiam pranie" above "Wywieszam pranie". While the room's slot is on
 * or about to start, the first one is the main button and the second is outlined;
 * while the bar "Pranie już wywieszone?" shows, the second is not repeated here.
 */
export function WashAndHang({
  terms,
  links,
  now,
  hanging,
  hangLabel,
  promptBlocks,
  t,
}: {
  terms: WashTerm[];
  links: WashLinks;
  now: number;
  /** Blocks of the hang prompt bar (its own button hangs the laundry). */
  promptBlocks: PromptBlock[];
  /** Laundry of the room hangs: "Pranie zabrane" is the main button then. */
  hanging: boolean;
  hangLabel: string;
  t: Texts;
}) {
  const target = useWashTarget(terms, links, now);
  const prompt = useActiveBlock(promptBlocks, now);
  const washFirst = target.primary && !!target.url;
  return (
    <>
      {target.url && <WashButton target={{ ...target, url: target.url }} helpUrl={links.helpUrl} t={t} />}
      {!prompt && (
        <Link href="/wywieszam" className={`${hanging || washFirst ? "btn-secondary" : "btn-primary"} w-full`}>
          {hangLabel}
        </Link>
      )}
    </>
  );
}
