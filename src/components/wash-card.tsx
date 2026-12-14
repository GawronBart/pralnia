"use client";

import type { Dictionary } from "@/i18n/dictionaries/pl";
import { fill } from "@/i18n/fill";
import { nearestMachines, washMoments, washTarget, type WashLinks, type WashTerm } from "@/lib/wash-link";
import { ChevronDown, ExternalLink } from "./icons";
import { LaundryCodes } from "./laundry-plan";
import { StepHead, stepFrame } from "./step";
import { useNowAt } from "./use-now-at";

type CardProps = {
  terms: WashTerm[];
  links: WashLinks;
  now: number;
  t: Dictionary["wash"];
  /** What the drawing shows, for screen readers. */
  planLabel: string;
  /** On the home page: its number among the steps, and whether it is the one needed now. */
  step?: { no: number; current: boolean; lead: string };
};

/**
 * "Zapłać i uruchom pralkę": the laundry room with the machines' device numbers, how to
 * pay, and the link to the dormitory washing machine site (in a new tab). Folded;
 * open from 15 minutes before the room's slot until its end, when the machine and
 * its number show in the heading too.
 */
export function WashCard({ terms, links, now: initialNow, t, planLabel, step }: CardProps) {
  const now = useNowAt(washMoments(terms), initialNow);
  const { url, primary, machine, code } = washTarget(terms, links, now);
  if (!url) return null;
  const highlighted = step ? step.current : primary;

  return (
    <details className={`group ${stepFrame(highlighted)}`} open={highlighted} data-testid="wash-card">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 p-4 [&::-webkit-details-marker]:hidden">
        <div className="min-w-0 space-y-1">
          {step ? <StepHead {...step} title={t.title} /> : <h2 className="panel-title">{t.title}</h2>}
          {machine !== null && code && (
            <p className={`text-sm font-medium tabular-nums ${step ? "pl-10" : ""}`} data-testid="wash-device">
              {fill(t.device, { machine: String(machine), code })}
            </p>
          )}
        </div>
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
          className={`${highlighted ? "btn-primary" : "btn-secondary"} w-full gap-2`}
          data-testid="wash-link"
          data-primary={highlighted}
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
