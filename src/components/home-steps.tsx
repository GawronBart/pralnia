"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { activeBlock, currentStep, stepMoments, type HangBlock, type Step } from "@/lib/home-step";
import { washTarget, type WashLinks, type WashTerm } from "@/lib/wash-link";
import { CollectLaundryForm, HangLaundryForm } from "./drying-forms";
import { Elapsed } from "./elapsed";
import { ArrowRight } from "./icons";
import { StepHead, stepFrame } from "./step";
import { useNowAt } from "./use-now-at";
import { WashCard } from "./wash-card";

export type HangingLaundry = { id: string; startedAt: string; since: string; reminder: string | null };

/**
 * The home page as the steps of a wash, in order: book, pay and start, hang,
 * collect. Only the step needed now is highlighted and has the filled button;
 * the others are short rows that still work.
 */
export function HomeSteps({
  now: initialNow,
  bookings,
  terms,
  links,
  blocks,
  hanging,
  nextBooking,
  rackHeading,
  rackNotes,
  t,
  washT,
  formsT,
  planLabel,
}: {
  now: number;
  bookings: boolean;
  terms: WashTerm[];
  links: WashLinks;
  blocks: HangBlock[];
  hanging: HangingLaundry[];
  /** "Najbliższy zapis" with the calendar, in the first step. */
  nextBooking: ReactNode;
  /** "Pranie pokoju na suszarce" and the link to the whole rack. */
  rackHeading: ReactNode;
  /** Under the hanging laundry: nothing hangs, just collected. */
  rackNotes: ReactNode;
  t: Dictionary["steps"];
  washT: Dictionary["wash"];
  formsT: Dictionary["dryingForms"];
  planLabel: string;
}) {
  const now = useNowAt(stepMoments({ terms, blocks }), initialNow);
  const payable = washTarget(terms, links, now).url !== null;
  const current = currentStep(
    { bookings, payable, terms, blocks, hungAt: hanging.map((h) => Date.parse(h.startedAt)) },
    now,
  );
  const block = activeBlock(blocks, now);
  // Without bookings or a payment site their steps are left out and the rest keeps counting from 1.
  const shown: Step[] = [...(bookings ? ["book" as const] : []), ...(payable ? ["pay" as const] : []), "hang", "collect"];
  const step = (name: Step) => ({ no: shown.indexOf(name) + 1, current: current === name });
  const item = (name: Step) => ({
    "data-testid": `step-${name}`,
    "data-current": current === name,
    "aria-current": current === name ? ("step" as const) : undefined,
  });

  return (
    <div className="space-y-8">
      <ol className="space-y-2.5">
        {bookings && (
          <li className={stepFrame(current === "book")} {...item("book")}>
            {current === "book" ? (
              <div className="space-y-4 p-4">
                <StepHead {...step("book")} title={t.book} lead={t.bookLead} />
                <Link href="/zapisy" className="btn-primary w-full">
                  {t.bookButton}
                </Link>
              </div>
            ) : (
              <StepLink href="/zapisy" {...step("book")} title={t.book} lead={t.bookLead} />
            )}
            {nextBooking}
          </li>
        )}
        {payable && (
          <li {...item("pay")}>
            <WashCard
              terms={terms}
              links={links}
              now={initialNow}
              t={washT}
              planLabel={planLabel}
              step={{ ...step("pay"), lead: t.payLead }}
            />
          </li>
        )}
        <li className={stepFrame(current === "hang")} {...item("hang")}>
          {current === "hang" && block ? (
            <div className="space-y-4 p-4">
              <StepHead {...step("hang")} title={t.hang} lead={t.hangLead} />
              <p className="notice" data-testid="hang-prompt">
                <strong className="font-semibold">{t.hangPrompt}</strong> {block.text}
              </p>
              <HangLaundryForm t={formsT} />
            </div>
          ) : (
            <StepLink href="/wywieszam" {...step("hang")} title={t.hang} lead={t.hangLead} />
          )}
        </li>
      </ol>

      <section className="space-y-3">
        {rackHeading}
        {hanging.length > 0 && (
          <div className={`space-y-4 p-4 ${stepFrame(current === "collect")}`} {...item("collect")}>
            <StepHead {...step("collect")} title={t.collect} lead={t.collectLead} />
            <div className="space-y-5 divide-y divide-border">
              {hanging.map((h) => (
                <article key={h.id} className="space-y-4 not-first:pt-5" data-testid="active-session" data-session-id={h.id}>
                  <div className="space-y-1.5">
                    <p className="text-[2.75rem] leading-none font-semibold tracking-tight tabular-nums">
                      <Elapsed startedAt={h.startedAt} serverNow={initialNow} />
                    </p>
                    <p className="muted text-sm tabular-nums" data-testid="hanging-since">
                      {h.since}
                    </p>
                    {h.reminder && (
                      <p className="muted text-sm tabular-nums" data-testid="reminder-at">
                        {h.reminder}
                      </p>
                    )}
                  </div>
                  <CollectLaundryForm sessionId={h.id} primary={current === "collect"} t={formsT} />
                </article>
              ))}
            </div>
          </div>
        )}
        {rackNotes}
      </section>
    </div>
  );
}

/** A step that is not needed now: the whole row is the link. */
function StepLink({ href, ...head }: { href: string; no: number; title: string; lead: string; current: boolean }) {
  return (
    <Link href={href} className="flex items-center justify-between gap-3 rounded-[14px] p-4 transition hover:bg-sunken">
      <StepHead {...head} />
      <ArrowRight />
    </Link>
  );
}
