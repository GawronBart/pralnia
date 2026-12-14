"use client";

import Link from "next/link";
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { fill } from "@/i18n/fill";
import { nearestMachines, washTarget, type WashLinks, type WashTerm } from "@/lib/wash-link";
import { useActiveBlock, type PromptBlock } from "./hang-prompt";
import { ChevronDown, ExternalLink } from "./icons";
import { LaundryCodes } from "./laundry-plan";
import { useWashNow } from "./use-wash-now";

type CardProps = {
  terms: WashTerm[];
  links: WashLinks;
  now: number;
  t: Dictionary["wash"];
  /** What the drawing shows, for screen readers. */
  planLabel: string;
};

/**
 * "Nastawiam pranie": the laundry room with the machines' device numbers, how to
 * pay, and the link to the dormitory washing machine site (in a new tab). Folded;
 * open from 15 minutes before the room's slot until its end, when the machine and
 * its number show in the heading too.
 */
export function WashCard({ terms, links, now: initialNow, t, planLabel }: CardProps) {
  const now = useWashNow(terms, initialNow);
  const { url, primary, machine, code } = washTarget(terms, links, now);
  if (!url) return null;

  return (
    <details className="group rounded-[14px] border border-border-strong bg-surface" open={primary} data-testid="wash-card">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="panel-title block">{t.title}</span>
          {machine !== null && code && (
            <span className="block text-sm font-medium tabular-nums" data-testid="wash-device">
              {fill(t.device, { machine: String(machine), code })}
            </span>
          )}
        </span>
        <span className="transition group-open:rotate-180">
          <ChevronDown />
        </span>
      </summary>
      <div className="space-y-4 px-4 pb-4">
        <LaundryCodes codes={links.machineCodes} mine={nearestMachines(terms, now)} label={planLabel} t={t} />
        <ol className="list-decimal space-y-2 pl-5 text-sm marker:font-semibold">
          {t.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className={`${primary ? "btn-primary" : "btn-secondary"} w-full gap-2`}
          data-testid="wash-link"
          data-primary={primary}
        >
          {t.pay}
          <ExternalLink />
          <span className="sr-only"> {t.paySr}</span>
        </a>
        {links.helpUrl && (
          <p className="text-center text-sm">
            <a
              href={links.helpUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="link inline-flex items-center gap-1"
              data-testid="wash-help"
            >
              {t.help}
              <ExternalLink small />
              <span className="sr-only"> {t.newTab}</span>
            </a>
          </p>
        )}
      </div>
    </details>
  );
}

/**
 * Home: "Nastawiam pranie" above "Wywieszam pranie". While the room's slot is on
 * or about to start, the link in the card is the main button and "Wywieszam
 * pranie" is outlined; while the bar "Pranie już wywieszone?" shows, it is not
 * repeated here.
 */
export function WashAndHang({
  hanging,
  hangLabel,
  promptBlocks,
  ...card
}: CardProps & {
  /** Laundry of the room hangs: "Pranie zabrane" is the main button then. */
  hanging: boolean;
  hangLabel: string;
  /** Blocks of the hang prompt bar (its own button hangs the laundry). */
  promptBlocks: PromptBlock[];
}) {
  const target = washTarget(card.terms, card.links, useWashNow(card.terms, card.now));
  const prompt = useActiveBlock(promptBlocks, card.now);
  const washFirst = target.primary && !!target.url;
  return (
    <>
      <WashCard {...card} />
      {!prompt && (
        <Link href="/wywieszam" className={`${hanging || washFirst ? "btn-secondary" : "btn-primary"} w-full`}>
          {hangLabel}
        </Link>
      )}
    </>
  );
}
