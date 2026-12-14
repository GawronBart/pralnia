import { describe, expect, it } from "vitest";
import {
  activeTerm,
  nearestMachines,
  nextWashChange,
  washLinksFrom,
  washTarget,
  WASH_LEAD_MS,
  type WashLinks,
} from "@/lib/wash-link";

const MIN = 60_000;
const at = Date.UTC(2026, 9, 25, 12); // 14:00 in Warsaw (CEST)
const slot = (start: number, hours: number, machine: number) => ({ start, end: start + hours * 60 * MIN, machine });

const links: WashLinks = {
  url: "https://pralki.ds.pg.edu.pl/",
  helpUrl: "https://pralki.ds.pg.edu.pl/pl/help",
  machineUrls: [null, null, "https://pralki.ds.pg.edu.pl/m/3", null],
  machineCodes: [null, null, null, null],
};
const plain = { primary: false, url: links.url, machine: null, code: null };

describe("washTarget", () => {
  const term = slot(at, 2, 3);

  it("is the plain site link without a slot nearby", () => {
    expect(washTarget([], links, at)).toEqual(plain);
    expect(washTarget([term], links, at - WASH_LEAD_MS - 1)).toEqual(plain);
  });

  it("leads with the machine's own link from 15 minutes before the slot until it ends", () => {
    const machine3 = { primary: true, url: "https://pralki.ds.pg.edu.pl/m/3", machine: 3, code: null };
    expect(washTarget([term], links, at - WASH_LEAD_MS)).toEqual(machine3);
    expect(washTarget([term], links, at + 90 * MIN)).toEqual(machine3);
    expect(washTarget([term], links, term.end)).toEqual(plain);
  });

  it("falls back to the site link for a machine without its own", () => {
    expect(washTarget([slot(at, 1, 1)], links, at)).toEqual({ primary: true, url: links.url, machine: 1, code: null });
    expect(washTarget([slot(at, 1, 9)], links, at)).toEqual({ primary: true, url: links.url, machine: 9, code: null });
  });

  it("shows the device number; the link stays the site (the purchase page skips the email login)", () => {
    const withCodes = { ...links, machineCodes: ["3351", "3352", "3353", "3354"] };
    expect(washTarget([slot(at, 1, 4)], withCodes, at)).toEqual({
      primary: true,
      url: links.url,
      machine: 4,
      code: "3354",
    });
    // The machine's own link wins; the number is still shown.
    expect(washTarget([slot(at, 1, 3)], withCodes, at)).toEqual({
      primary: true,
      url: "https://pralki.ds.pg.edu.pl/m/3",
      machine: 3,
      code: "3353",
    });
    // No site link: no button, also during the slot.
    expect(washTarget([slot(at, 1, 2)], { ...withCodes, url: null }, at).url).toBeNull();
    // Outside the slot: the site, no number.
    expect(washTarget([slot(at, 1, 4)], withCodes, at + 2 * 60 * MIN)).toEqual(plain);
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

describe("nearestMachines", () => {
  it("are the machines of the slot that is on or comes first, all that overlap it", () => {
    const tomorrow = slot(at + 24 * 60 * MIN, 1, 4);
    expect(nearestMachines([tomorrow, slot(at, 2, 1)], at)).toEqual([1]);
    expect(nearestMachines([slot(at, 2, 1), slot(at + 60 * MIN, 1, 3), tomorrow], at)).toEqual([1, 3]);
    // Right after another one: not yet.
    expect(nearestMachines([slot(at, 1, 1), slot(at + 60 * MIN, 1, 3)], at)).toEqual([1]);
  });

  it("move on when the slot ends", () => {
    const terms = [slot(at, 1, 1), slot(at + 24 * 60 * MIN, 1, 4)];
    expect(nearestMachines(terms, at + 60 * MIN)).toEqual([4]);
    expect(nearestMachines(terms, at + 48 * 60 * MIN)).toEqual([]);
    expect(nearestMachines([], at)).toEqual([]);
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

describe("washLinksFrom", () => {
  const settings = {
    wash_url: "https://pralki.ds.pg.edu.pl/",
    wash_help_url: "https://pralki.ds.pg.edu.pl/pl/help",
    wash_help_url_en: null,
    wash_url_machine_1: null,
    wash_url_machine_2: "https://pralki.ds.pg.edu.pl/m/2",
    wash_url_machine_3: null,
    wash_url_machine_4: null,
    wash_device_code_1: "3351",
    wash_device_code_2: null,
    wash_device_code_3: "3353",
    wash_device_code_4: "3354",
  };

  it("takes the links and device numbers by machine, the Polish instructions when there is no English", () => {
    expect(washLinksFrom(settings, "en")).toEqual({
      url: "https://pralki.ds.pg.edu.pl/",
      helpUrl: "https://pralki.ds.pg.edu.pl/pl/help",
      machineUrls: [null, "https://pralki.ds.pg.edu.pl/m/2", null, null],
      machineCodes: ["3351", null, "3353", "3354"],
    });
    expect(washLinksFrom(null, "pl")).toEqual({
      url: null,
      helpUrl: null,
      machineUrls: [null, null, null, null],
      machineCodes: [null, null, null, null],
    });
  });
});
