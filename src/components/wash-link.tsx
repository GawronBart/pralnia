"use client";

import Link from "next/link";
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { fill } from "@/i18n/fill";
import { washTarget, type WashLinks, type WashTarget, type WashTerm } from "@/lib/wash-link";
import { ExternalLink } from "./icons";
import { useActiveBlock, type PromptBlock } from "./hang-prompt";
import { PayGuide } from "./pay-guide";
import { useWashNow } from "./use-wash-now";

type Texts = Dictionary["wash"];

/**
 * "Nastawiam pranie": a plain link to the dormitory washing machine site, in a
 * new tab; during the room's slot with the machine's device number below it.
 */
function WashButton({
  target: { url, primary, machine, code },
  t,
}: {
  target: WashTarget & { url: string };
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
  const target = washTarget(terms, links, useWashNow(terms, now));
  if (!target.url) return null;
  return <WashButton target={{ ...target, url: target.url }} t={t} />;
}

/**
 * Home: "Nastawiam pranie", how to pay, then "Wywieszam pranie". While the room's slot is on
 * or about to start, the first one is the main button and the last is outlined;
 * while the bar "Pranie już wywieszone?" shows, the last is not repeated here.
 */
export function WashAndHang({
  terms,
  links,
  now,
  hanging,
  hangLabel,
  promptBlocks,
  t,
  payT,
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
  payT: Dictionary["payGuide"];
}) {
  const target = washTarget(terms, links, useWashNow(terms, now));
  const prompt = useActiveBlock(promptBlocks, now);
  const washFirst = target.primary && !!target.url;
  return (
    <>
      {target.url && <WashButton target={{ ...target, url: target.url }} t={t} />}
      <PayGuide terms={terms} links={links} now={now} t={payT} />
      {!prompt && (
        <Link href="/wywieszam" className={`${hanging || washFirst ? "btn-secondary" : "btn-primary"} w-full`}>
          {hangLabel}
        </Link>
      )}
    </>
  );
}
