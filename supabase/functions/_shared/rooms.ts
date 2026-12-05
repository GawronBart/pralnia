// Room number normalization and matching — the single source of truth.
// Pure TypeScript with no imports, so it runs in Next.js (via the @shared alias)
// and in Supabase Edge Functions (Deno) alike.

/**
 * Canonical room code: digits, optionally one letter, optionally one more digit
 * after the letter: 215, 215A, 414A1. Keep in sync with rooms.code in the DB.
 */
export const ROOM_CODE_PATTERN = /^[0-9]+(?:[A-Z][0-9]?)?$/;

/**
 * Uppercases and removes every character that is not a letter or a digit
 * (spaces, dots, dashes, slashes...): "215 a." -> "215A", "112B." -> "112B",
 * "414 a-1" -> "414A1".
 * Non-Latin letters are kept on purpose, so "215Ą" stays invalid instead of
 * silently turning into "215".
 */
export function normalizeRoom(raw: string): string {
  return raw.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
}

export function isValidRoomCode(code: string): boolean {
  return ROOM_CODE_PATTERN.test(code);
}

/** Sort order: numeric first (99 < 101), then letter, then digit (401A < 401A1 < 401A2). */
export function compareRoomCodes(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}

export type RoomMatch =
  | { status: "empty"; normalized: "" }
  | { status: "ok"; normalized: string; room: string; via: "alias" | "exact" | "only-room" }
  | { status: "ambiguous"; normalized: string; candidates: string[] }
  | { status: "unknown"; normalized: string };

/**
 * Matches a raw cell value against known rooms. An alias wins, then an exact
 * code. A bare number that only exists in longer forms matches when exactly
 * one room has that number ("101" -> 101A); with several it is "ambiguous"
 * (212 vs 212A/212B). A number with a letter is never completed ("401A" vs
 * 401A1/401A2, "414A" vs 414A1). An admin resolves ambiguous values by adding
 * an alias.
 */
export function matchRoom(
  raw: string,
  rooms: ReadonlySet<string>,
  aliases: ReadonlyMap<string, string> = new Map(),
): RoomMatch {
  const normalized = normalizeRoom(raw);
  if (normalized === "") return { status: "empty", normalized: "" };

  const aliased = aliases.get(normalized);
  if (aliased !== undefined) {
    return { status: "ok", normalized, room: aliased, via: "alias" };
  }
  if (rooms.has(normalized)) {
    return { status: "ok", normalized, room: normalized, via: "exact" };
  }
  const candidates = [...rooms].filter((r) => completesPartial(normalized, r)).sort(compareRoomCodes);
  if (candidates.length === 1 && /^[0-9]+$/.test(normalized)) {
    return { status: "ok", normalized, room: candidates[0], via: "only-room" };
  }
  if (candidates.length > 0) {
    return { status: "ambiguous", normalized, candidates };
  }
  return { status: "unknown", normalized };
}

/**
 * Whether a normalized value could be a room number at all. Without a single
 * digit ("SS", "AWARIA") it cannot, so the schedule ignores it.
 */
export function looksLikeRoom(normalized: string): boolean {
  return /[0-9]/.test(normalized);
}

/**
 * Whether `room` is a longer form of the partial code: "401" -> 401A, 401A1;
 * "401A" -> 401A1. A different number ("21" vs "215A") never counts.
 */
function completesPartial(partial: string, room: string): boolean {
  if (room.length <= partial.length || !room.startsWith(partial)) return false;
  const rest = room.slice(partial.length);
  if (/^[0-9]+$/.test(partial)) return /^[A-Z][0-9]?$/.test(rest);
  if (/^[0-9]+[A-Z]$/.test(partial)) return /^[0-9]$/.test(rest);
  return false;
}

export type ParsedRoomList = {
  /** Unique valid codes in input order. */
  valid: string[];
  /** Raw entries that did not normalize to a valid code. */
  invalid: string[];
};

/**
 * Parses a pasted list of rooms. Entries are separated by new lines, commas,
 * semicolons or tabs; a whitespace-separated run is split further only when it
 * holds several numbers ("101 102 103"), so "215 A" and "414 A 1" stay one room.
 */
export function parseRoomList(text: string): ParsedRoomList {
  const entries = text
    .split(/[\n\r,;\t]+/)
    .flatMap((chunk) => {
      const tokens = chunk.trim().split(/\s+/).filter(Boolean);
      const numericTokens = tokens.filter((t) => /^[0-9]/.test(t));
      return numericTokens.length > 1 ? splitByNumbers(tokens) : [chunk];
    })
    .map((e) => e.trim())
    .filter(Boolean);

  const valid: string[] = [];
  const seen = new Set<string>();
  const invalid: string[] = [];
  for (const entry of entries) {
    const code = normalizeRoom(entry);
    if (!isValidRoomCode(code)) {
      invalid.push(entry);
    } else if (!seen.has(code)) {
      seen.add(code);
      valid.push(code);
    }
  }
  return { valid, invalid };
}

/**
 * Groups tokens so each group starts at a token beginning with a digit, except
 * a lone digit right after a lone letter, which finishes the code ("414 A 1").
 */
function splitByNumbers(tokens: string[]): string[] {
  const groups: string[][] = [];
  for (const token of tokens) {
    const current = groups[groups.length - 1];
    const previous = current?.[current.length - 1];
    const finishesCode = /^[0-9]$/.test(token) && previous !== undefined && /^\p{L}$/u.test(previous);
    if (current && (finishesCode || !/^[0-9]/.test(token))) current.push(token);
    else groups.push([token]);
  }
  return groups.map((g) => g.join(" "));
}
