// "Nastawiam pranie": which link the button opens and whether it is the main
// button. A plain link to the dormitory washing machine site; nothing is stored.

/** A slot of the room (a booking in the app or an entry in the sheet), as timestamps. */
export type WashTerm = { start: number; end: number; machine: number };

export type WashLinks = {
  /** The dormitory washing machine site; null = no button. */
  url: string | null;
  /** "Instrukcja" in the viewer's language; null = no link. */
  helpUrl: string | null;
  /** Optional addresses of machines 1-4 (index 0 = machine 1). */
  machineUrls: (string | null)[];
};

/** The button turns into the main one this long before the room's slot starts. */
export const WASH_LEAD_MS = 15 * 60_000;

/** The room's slot that is on or starts within 15 minutes, if any (the earliest one). */
export function activeTerm(terms: WashTerm[], now: number): WashTerm | null {
  return (
    terms
      .filter((t) => t.start - WASH_LEAD_MS <= now && now < t.end)
      .sort((a, b) => a.start - b.start)[0] ?? null
  );
}

/** The link of the button: the machine's own address during its slot, otherwise the site. */
export function washTarget(
  terms: WashTerm[],
  links: WashLinks,
  now: number,
): { primary: boolean; url: string | null } {
  const term = activeTerm(terms, now);
  if (!term) return { primary: false, url: links.url };
  return { primary: true, url: links.machineUrls[term.machine - 1] ?? links.url };
}

/** The next moment the button changes (a window opens or closes), or null. */
export function nextWashChange(terms: WashTerm[], now: number): number | null {
  const moments = terms.flatMap((t) => [t.start - WASH_LEAD_MS, t.end]).filter((at) => at > now);
  return moments.length ? Math.min(...moments) : null;
}
