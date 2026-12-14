"use client";

import { useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { fill } from "@/i18n/fill";
import { nearestMachines, washMoments, washTarget, type WashLinks, type WashTerm } from "@/lib/wash-link";
import { CopyCode } from "./copy-code";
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
  const highlighted = step ? step.current : primary;
  const [open, setOpen] = useState(highlighted);
  if (!url) return null;

  // Under the heading, folded or not. Not inside <summary>: a button in a button is
  // out of reach for some screen readers, so it moves out of the folded card.
  const device = machine !== null && code && (
    <p
      className={`flex flex-wrap items-center gap-x-1.5 gap-y-1 pr-4 pb-4 text-sm font-medium ${step ? "pl-14" : "pl-4"}`}
      data-testid="wash-device"
    >
      {fill(t.device, { machine: String(machine) })} <CopyCode machine={machine} code={code} t={t} />
    </p>
  );

  return (
    <div className={stepFrame(highlighted)}>
      <details
        className="group"
        open={highlighted}
        onToggle={(e) => setOpen(e.currentTarget.open)}
        data-testid="wash-card"
      >
        <summary
          className={`flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 p-4 [&::-webkit-details-marker]:hidden ${device ? "pb-1.5" : ""}`}
        >
          {step ? <StepHead {...step} title={t.title} /> : <h2 className="panel-title">{t.title}</h2>}
          <span className="transition group-open:rotate-180">
            <ChevronDown />
          </span>
        </summary>
        {open && device}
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
      {!open && device}
    </div>
  );
}
