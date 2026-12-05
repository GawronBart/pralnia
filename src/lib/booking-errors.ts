import { translateDbMessage } from "@/i18n/db-errors";
import type { Dictionary } from "@/i18n/dictionaries/pl";

export type FlowResult =
  | { ok: true; bookingId: string }
  | { ok: false; code: "db"; message: string }
  | { ok: false; code: "taken" | "not_in_sheet" | "sheet_error" | "unauthorized" | "bad_request" }
  /** The function did not answer (stopped, down, timed out) or answered something else. */
  | { ok: false; code: "unavailable" };

/** The "bookings" function's answer; anything without its shape means it is not running. */
export function flowResultFrom(status: number, body: unknown): FlowResult {
  if (body && typeof body === "object" && "ok" in body) return body as FlowResult;
  if (status === 401) return { ok: false, code: "unauthorized" };
  return { ok: false, code: "unavailable" };
}

/** A failed result as a message in the dictionary's language: the reason when it is known. */
export function bookingErrorText(result: FlowResult | null, t: Dictionary, fallback: string): string {
  if (!result || result.ok) return fallback;
  switch (result.code) {
    case "db":
      return translateDbMessage(result.message, t) ?? fallback;
    case "taken":
      return t.bookings.taken;
    case "not_in_sheet":
      return t.bookings.notInSheet;
    case "sheet_error":
      return t.bookings.sheetError;
    case "unavailable":
      return t.bookings.unavailable;
    case "unauthorized":
      return t.bookings.reload;
    default:
      return fallback;
  }
}
