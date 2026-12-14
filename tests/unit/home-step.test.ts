import { describe, expect, it } from "vitest";
import { activeBlock, currentStep, stepMoments, type HomeState } from "@/lib/home-step";

const MIN = 60_000;
const HOUR = 60 * MIN;
const start = Date.UTC(2026, 11, 14, 13); // 14:00 in Warsaw
const term = { start, end: start + 2 * HOUR, machine: 3 };
const block = { endsAt: term.end, hideAt: term.end + 3 * HOUR, text: "Pralka 3, termin skończył się o 16:00." };
const nothing: HomeState = { bookings: true, payable: true, terms: [], blocks: [], hungAt: [] };
const booked: HomeState = { ...nothing, terms: [term], blocks: [block] };

describe("currentStep", () => {
  it("is booking without a slot", () => {
    expect(currentStep(nothing, start)).toBe("book");
  });

  it("is nothing while the slot is still ahead", () => {
    expect(currentStep(booked, start - 24 * HOUR)).toBeNull();
    expect(currentStep(booked, start - 15 * MIN - 1)).toBeNull();
  });

  it("is paying from 15 minutes before the slot until its end", () => {
    expect(currentStep(booked, start - 15 * MIN)).toBe("pay");
    expect(currentStep(booked, term.end - 1)).toBe("pay");
  });

  it("is hanging from the end of the slot until the time to ask runs out, then booking again", () => {
    expect(currentStep(booked, term.end)).toBe("hang");
    expect(currentStep(booked, block.hideAt - 1)).toBe("hang");
    expect(currentStep(booked, block.hideAt)).toBe("book");
  });

  it("is collecting while laundry hangs, also with a slot ahead", () => {
    expect(currentStep({ ...nothing, hungAt: [start] }, start + HOUR)).toBe("collect");
    expect(currentStep({ ...booked, hungAt: [start - 24 * HOUR] }, start - HOUR)).toBe("collect");
  });

  it("puts the slot and the laundry in the machine before older laundry on the rack", () => {
    const older = { ...booked, hungAt: [start - 24 * HOUR] };
    expect(currentStep(older, start)).toBe("pay");
    expect(currentStep(older, term.end)).toBe("hang");
  });

  it("is collecting once this slot's laundry hangs, even before the slot ends", () => {
    // The database leaves the block out then.
    expect(currentStep({ ...booked, blocks: [], hungAt: [start + HOUR] }, start + HOUR)).toBe("collect");
    // Another slot right after it still needs paying.
    const next = { start: term.end, end: term.end + HOUR, machine: 3 };
    expect(currentStep({ ...nothing, terms: [term, next], hungAt: [start + HOUR] }, term.end)).toBe("pay");
  });

  it("skips what is turned off", () => {
    expect(currentStep({ ...nothing, bookings: false }, start)).toBeNull();
    expect(currentStep({ ...booked, payable: false }, start)).toBeNull();
    expect(currentStep({ ...booked, payable: false }, term.end)).toBe("hang");
  });
});

describe("activeBlock and stepMoments", () => {
  it("cover the same window", () => {
    expect(activeBlock([block], block.endsAt - 1)).toBeNull();
    expect(activeBlock([block], block.endsAt)).toBe(block);
    expect(activeBlock([block], block.hideAt)).toBeNull();
    expect(stepMoments(booked)).toEqual([start - 15 * MIN, term.end, block.endsAt, block.hideAt]);
  });
});
