"use client";

import type { Dictionary } from "@/i18n/dictionaries/pl";
import { activeTerm, nearestMachines, type WashLinks, type WashTerm } from "@/lib/wash-link";
import { ExternalLink } from "./icons";
import { useWashNow } from "./use-wash-now";

/**
 * "Jak zapłacić za pranie?": the steps on the dormitory washing machine site with
 * the machines' device numbers (from the settings). Folded; open from 15 minutes
 * before the room's slot until its end. The machine of the nearest slot is marked.
 */
export function PayGuide({
  terms,
  links,
  now: initialNow,
  t,
}: {
  terms: WashTerm[];
  links: WashLinks;
  now: number;
  t: Dictionary["payGuide"];
}) {
  const now = useWashNow(terms, initialNow);
  if (!links.url) return null;
  const mine = nearestMachines(terms, now);
  const rows = links.machineCodes.flatMap((code, i) => (code ? [{ machine: i + 1, code, place: t.places[i] }] : []));

  return (
    <details
      className="rounded-[14px] border border-border bg-surface px-4"
      open={activeTerm(terms, now) !== null}
      data-testid="pay-guide"
    >
      <summary className="link min-h-11 cursor-pointer py-3 text-sm">{t.title}</summary>
      <ol className="list-decimal space-y-3 pb-4 pl-5 text-sm marker:font-semibold">
        <li>
          {t.open}{" "}
          <a
            href={links.url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-small mt-1.5 flex w-fit gap-1.5"
            data-testid="pay-site"
          >
            {new URL(links.url).host}
            <ExternalLink small />
            <span className="sr-only"> {t.newTab}</span>
          </a>
        </li>
        <li>{t.logIn}</li>
        <li>
          {t.device}
          {rows.length > 0 && (
            <table className="mt-2 w-full border-collapse tabular-nums">
              <thead>
                <tr className="muted border-b border-border text-left text-xs">
                  <th className="px-2 py-1.5 font-medium">{t.machine}</th>
                  <th className="px-2 py-1.5 font-medium">{t.code}</th>
                  <th className="px-2 py-1.5 font-medium">{t.place}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ machine, code, place }) => (
                  <tr
                    key={machine}
                    className={`border-b border-border last:border-0 ${
                      mine.includes(machine) ? "bg-(--mine-bg) font-semibold text-(--mine-text)" : ""
                    }`}
                    data-testid={`pay-machine-${machine}`}
                    data-mine={mine.includes(machine)}
                  >
                    <td className="px-2 py-2">{machine}</td>
                    <td className="px-2 py-2 text-base font-semibold">{code}</td>
                    <td className="px-2 py-2">
                      {place}
                      {mine.includes(machine) && <span className="block text-xs">{t.mine}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </li>
        <li>{t.pay}</li>
        <li>{t.scan}</li>
      </ol>
      {links.helpUrl && (
        <p className="pb-4 text-sm">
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
    </details>
  );
}
