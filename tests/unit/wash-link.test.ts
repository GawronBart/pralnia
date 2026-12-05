import { describe, expect, it } from "vitest";
import { activeTerm, nextWashChange, washTarget, WASH_LEAD_MS, type WashLinks } from "@/lib/wash-link";

const MIN = 60_000;
const at = Date.UTC(2026, 9, 25, 12); // 14:00 in Warsaw (CEST)
const slot = (start: number, hours: number, machine: number) => ({ start, end: start + hours * 60 * MIN, machine });

const links: WashLinks = {
  url: "https://pralki.ds.pg.edu.pl/",
  helpUrl: "https://pralki.ds.pg.edu.pl/pl/help",
  machineUrls: [null, null, "https://pralki.ds.pg.edu.pl/m/3", null],
};

describe("washTarget", () => {
  const term = slot(at, 2, 3);

  it("is the plain site link without a slot nearby", () => {
    expect(washTarget([], links, at)).toEqual({ primary: false, url: links.url });
    expect(washTarget([term], links, at - WASH_LEAD_MS - 1)).toEqual({ primary: false, url: links.url });
  });

  it("leads with the machine's own link from 15 minutes before the slot until it ends", () => {
    const machine3 = { primary: true, url: "https://pralki.ds.pg.edu.pl/m/3" };
    expect(washTarget([term], links, at - WASH_LEAD_MS)).toEqual(machine3);
    expect(washTarget([term], links, at + 90 * MIN)).toEqual(machine3);
    expect(washTarget([term], links, term.end)).toEqual({ primary: false, url: links.url });
  });

  it("falls back to the site link for a machine without its own", () => {
    expect(washTarget([slot(at, 1, 1)], links, at)).toEqual({ primary: true, url: links.url });
    expect(washTarget([slot(at, 1, 9)], links, at)).toEqual({ primary: true, url: links.url });
  });

  it("has no link when the site link is empty", () => {
    expect(washTarget([], { ...links, url: null }, at).url).toBeNull();
  });
});

describe("activeTerm", () => {
  it("picks the earliest slot that is on or about to start", () => {
    const running = slot(at - 30 * MIN, 1, 1);
    const soon = slot(at + 10 * MIN, 1, 3);
    expect(activeTerm([soon, running], at)).toBe(running);
    expect(activeTerm([soon, slot(at + 3 * 60 * MIN, 1, 2)], at)).toBe(soon);
  });
});

describe("nextWashChange", () => {
  it("is the next window start or end", () => {
    const term = slot(at + 60 * MIN, 1, 3);
    expect(nextWashChange([term], at)).toBe(term.start - WASH_LEAD_MS);
    expect(nextWashChange([term], term.start)).toBe(term.end);
    expect(nextWashChange([term], term.end)).toBeNull();
    expect(nextWashChange([], at)).toBeNull();
  });
});
