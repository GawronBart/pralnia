// The steps of a wash on the home page, in order, and which one is needed now.
import { activeTerms, washMoments, type WashTerm } from "./wash-link";

/** Book a machine, pay and start it, hang the laundry on the rack, collect it. */
export type Step = "book" | "pay" | "hang" | "collect";

/**
 * A block of the room's hours without laundry hung since it began: "Pranie już
 * wywieszone?" is asked from its end until `hideAt`.
 */
export type HangBlock = { endsAt: number; hideAt: number; text: string };

export type HomeState = {
  /** Booking is open to this person. */
  bookings: boolean;
  /** There is a payment site to lead to. */
  payable: boolean;
  /** The room's slots, on now or coming. */
  terms: WashTerm[];
  blocks: HangBlock[];
  /** When each laundry hanging now was hung. */
  hungAt: number[];
};

/** The block "Pranie już wywieszone?" is about now, if any. */
export function activeBlock(blocks: HangBlock[], now: number): HangBlock | null {
  return blocks.find((b) => b.endsAt <= now && now < b.hideAt) ?? null;
}

/**
 * The one step to highlight, or null when there is nothing to do now (a booking
 * ahead). What the clock decides comes first: the slot that is on, then the
 * laundry waiting in the machine, then the one on the rack. A slot whose laundry
 * already hangs needs no payment any more.
 */
export function currentStep({ bookings, payable, terms, blocks, hungAt }: HomeState, now: number): Step | null {
  if (payable && activeTerms(terms, now).some((t) => !hungAt.some((at) => at >= t.start))) return "pay";
  if (activeBlock(blocks, now)) return "hang";
  if (hungAt.length > 0) return "collect";
  if (bookings && !terms.some((t) => now < t.end)) return "book";
  return null;
}

/** Every moment at which the step may change. */
export function stepMoments({ terms, blocks }: Pick<HomeState, "terms" | "blocks">): number[] {
  return [...washMoments(terms), ...blocks.flatMap((b) => [b.endsAt, b.hideAt])];
}
