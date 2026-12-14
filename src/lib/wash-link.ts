// "Nastawiam pranie": which link the button opens and whether it is the main
// button. A plain link to the dormitory washing machine site; nothing is stored.

/** A slot of the room (a booking in the app or an entry in the sheet), as timestamps. */
export type WashTerm = { start: number; end: number; machine: number };

export type WashLinks = {
  /** The dormitory washing machine site; null = no button. */
  url: string | null;
  /** The site's own instructions in the viewer's language; null = no link. */
  helpUrl: string | null;
  /** Optional addresses of machines 1-4 (index 0 = machine 1). */
  machineUrls: (string | null)[];
  /** Device numbers of machines 1-4 ("Kod urządzenia" on the payment machine), digits or null. */
  machineCodes: (string | null)[];
};

/** What the button shows and opens; `machine` and `code` only for the room's slot. */
export type WashTarget = { primary: boolean; url: string | null; machine: number | null; code: string | null };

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

/** Machines of the room's nearest slot (on now or coming), with others at the same time. */
export function nearestMachines(terms: WashTerm[], now: number): number[] {
  const first = terms.filter((t) => now < t.end).sort((a, b) => a.start - b.start)[0];
  if (!first) return [];
  return [...new Set(terms.filter((t) => t.start < first.end && first.start < t.end).map((t) => t.machine))];
}

/**
 * The link of the button: the site, or during the room's slot the machine's own
 * address when an admin set one. Not the purchase page of the device number:
 * logged out, it leads past the choice to log in by email (no PG account).
 */
export function washTarget(terms: WashTerm[], links: WashLinks, now: number): WashTarget {
  const term = activeTerm(terms, now);
  if (!term) return { primary: false, url: links.url, machine: null, code: null };
  const code = links.machineCodes[term.machine - 1] ?? null;
  const url = links.machineUrls[term.machine - 1] ?? links.url;
  return { primary: true, url, machine: term.machine, code };
}

/** The next moment the button changes (a window opens or closes), or null. */
export function nextWashChange(terms: WashTerm[], now: number): number | null {
  const moments = terms.flatMap((t) => [t.start - WASH_LEAD_MS, t.end]).filter((at) => at > now);
  return moments.length ? Math.min(...moments) : null;
}

/** The settings columns the button needs (select them all). */
export type WashSettings = {
  wash_url: string | null;
  wash_help_url: string | null;
  wash_help_url_en: string | null;
  wash_url_machine_1: string | null;
  wash_url_machine_2: string | null;
  wash_url_machine_3: string | null;
  wash_url_machine_4: string | null;
  wash_device_code_1: string | null;
  wash_device_code_2: string | null;
  wash_device_code_3: string | null;
  wash_device_code_4: string | null;
};

/** The button's links from the settings, the instructions in the viewer's language. */
export function washLinksFrom(s: WashSettings | null | undefined, locale: "pl" | "en"): WashLinks {
  return {
    url: s?.wash_url ?? null,
    helpUrl: (locale === "en" ? s?.wash_help_url_en : null) ?? s?.wash_help_url ?? null,
    machineUrls: [s?.wash_url_machine_1, s?.wash_url_machine_2, s?.wash_url_machine_3, s?.wash_url_machine_4].map(
      (v) => v ?? null,
    ),
    machineCodes: [s?.wash_device_code_1, s?.wash_device_code_2, s?.wash_device_code_3, s?.wash_device_code_4].map(
      (v) => v ?? null,
    ),
  };
}
