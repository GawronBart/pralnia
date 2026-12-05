// Reading the laundry schedule from the Google Sheet. Pure TypeScript, shared
// by the "sync-sheet" Edge Function and the unit tests (tests/unit/sheet.test.ts).
//
// Layout of every schedule tab (P1, P2, …): week blocks one under another.
//   ,,,,nr.3,nr.4,nr.3,nr.4,…            <- machine header ("nr.N")
//   ,,Od:,Do:,Pn. 12.10,,Wt. 13.10,,…     <- day header (date at each day's first column)
//   ,,06:00,07:00,315a,,…                 <- one row per hour, room numbers in cells
// Everything else (rules, notes, the keeper's name, stray values) is ignored.
// scheduleCells / locateSlot find the cells of a booking for writing (bookings).
import { looksLikeRoom, matchRoom } from "./rooms.ts";

export const TIME_ZONE = "Europe/Warsaw";

// ---------------------------------------------------------------------------
// CSV (RFC 4180: quotes, doubled quotes, line breaks inside quotes)
// ---------------------------------------------------------------------------

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.replace(/^﻿/, "");

  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Spreadsheet address and tabs
// ---------------------------------------------------------------------------

/** "https://docs.google.com/spreadsheets/d/<id>/edit…" -> "<id>". */
export function spreadsheetId(url: string): string | null {
  return url.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/)?.[1] ?? null;
}

export function csvExportUrl(id: string, gid: string): string {
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${encodeURIComponent(gid)}`;
}

export function htmlViewUrl(id: string): string {
  return `https://docs.google.com/spreadsheets/d/${id}/htmlview`;
}

export type SheetTab = { name: string; gid: string };

/** Schedule tabs are named "P" + number, e.g. "P1 - 2 from WINDOW". */
export const SCHEDULE_TAB = /^P\s*\d+(?!\d)/i;

/**
 * Lists the tabs of a public spreadsheet from its "htmlview" page, which
 * embeds entries like {name: "P1 - …", pageUrl: "…", gid: "0"}.
 */
export function parseSheetTabs(html: string): SheetTab[] {
  const tabs: SheetTab[] = [];
  const seen = new Set<string>();
  const re = /\{name:\s*"((?:[^"\\]|\\.)*)",[^{}]*?gid:\s*"(\d+)"/g;
  for (const m of html.matchAll(re)) {
    if (seen.has(m[2])) continue;
    seen.add(m[2]);
    tabs.push({ name: unescapeJs(m[1]).trim(), gid: m[2] });
  }
  return tabs;
}

function unescapeJs(value: string): string {
  return value
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(.)/g, "$1");
}

// ---------------------------------------------------------------------------
// Dates without a year ("Pn. 12.10")
// ---------------------------------------------------------------------------

/** Today's date in Warsaw as "YYYY-MM-DD". */
export function localDate(now: Date, timeZone = TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const DAY_CELL =
  /^(pn|pon|wt|śr|sr|cz|czw|pt|pią|pia|sb|sob|so|nd|nie|niedz)\.?\s*(\d{1,2})\.(\d{1,2})(?:\.(\d{2}|\d{4}))?\.?$/iu;

/**
 * Picks the year that puts day.month closest to today, so a December sheet
 * read in January (or the other way round) gets the right year.
 */
export function inferDate(day: number, month: number, today: string, year?: number): string | null {
  const iso = (y: number) => {
    const d = new Date(Date.UTC(y, month - 1, day));
    return d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? d : null;
  };
  if (year !== undefined) {
    const d = iso(year < 100 ? 2000 + year : year);
    return d ? d.toISOString().slice(0, 10) : null;
  }
  const ref = new Date(`${today}T00:00:00Z`);
  const y = ref.getUTCFullYear();
  let best: Date | null = null;
  for (const candidate of [y - 1, y, y + 1]) {
    const d = iso(candidate);
    if (d && (!best || Math.abs(d.getTime() - ref.getTime()) < Math.abs(best.getTime() - ref.getTime()))) {
      best = d;
    }
  }
  return best ? best.toISOString().slice(0, 10) : null;
}

export function parseDayCell(value: string, today: string): string | null {
  const m = value.trim().match(DAY_CELL);
  if (!m) return null;
  return inferDate(Number(m[2]), Number(m[3]), today, m[4] ? Number(m[4]) : undefined);
}

// ---------------------------------------------------------------------------
// Schedule tab
// ---------------------------------------------------------------------------

export type ParsedSlot = { date: string; hour: number; machine: number; raw: string; tab: string };

const MACHINE_CELL = /^nr\.?\s*(\d)$/i;
const TIME_CELL = /^(\d{1,2}):(\d{2})$/;

/** One hour of one machine on one day, with its place in the tab (0-based) and value ("" when free). */
export type ScheduleCell = { date: string; hour: number; machine: number; row: number; col: number; value: string };

/**
 * `dates` lists every day that has a column in the sheet, including empty
 * ones, so a day cleared in the sheet also gets cleared in the database.
 */
export function parseScheduleTab(
  csv: string,
  tab: string,
  today: string,
): { slots: ParsedSlot[]; dates: string[]; warnings: string[] } {
  return parseScheduleRows(parseCsv(csv), tab, today);
}

/** The same for rows read through the Sheets API (they may be ragged or shorter). */
export function parseScheduleRows(
  rows: unknown[][],
  tab: string,
  today: string,
): { slots: ParsedSlot[]; dates: string[]; warnings: string[] } {
  const { cells, dates, warnings } = scheduleCells(rows, tab, today);
  const slots = cells
    .filter((c) => c.value !== "")
    .map(({ date, hour, machine, value }) => ({ date, hour, machine, raw: value, tab }));
  return { slots, dates, warnings };
}

/** Every schedule cell of a tab, free ones included (for writing into the sheet). */
export function scheduleCells(
  input: unknown[][],
  tab: string,
  today: string,
): { cells: ScheduleCell[]; dates: string[]; warnings: string[] } {
  const rows = input.map((row) => (Array.isArray(row) ? row.map((v) => (v == null ? "" : String(v))) : []));
  const cells: ScheduleCell[] = [];
  const dates = new Set<string>();
  const warnings: string[] = [];
  const cell = (r: number, c: number) => (rows[r]?.[c] ?? "").trim();

  let r = 0;
  while (r < rows.length) {
    const machineCols = rows[r]
      .map((value, col) => ({ col, m: value.trim().match(MACHINE_CELL) }))
      .filter((x) => x.m)
      .map((x) => ({ col: x.col, machine: Number(x.m![1]) }));
    if (machineCols.length < 2) {
      r++;
      continue;
    }

    // Day header: the next row with at least one date.
    const dayRow = r + 1;
    const dayCells = (rows[dayRow] ?? []).map((v) => parseDayCell(v, today));
    if (!dayCells.some(Boolean)) {
      warnings.push(`${tab}: wiersz ${r + 1} ma numery pralek, ale pod nim nie ma dat`);
      r++;
      continue;
    }
    const timeCol = (rows[dayRow] ?? []).findIndex((v) => /^od:?$/i.test(v.trim()));

    // Each machine column belongs to the nearest date at or before it.
    const columns: { col: number; machine: number; date: string }[] = [];
    for (const { col, machine } of machineCols) {
      let date: string | null = null;
      for (let c = col; c >= 0 && date === null; c--) date = dayCells[c] ?? null;
      if (date) {
        columns.push({ col, machine, date });
        dates.add(date);
      } else {
        warnings.push(`${tab}: kolumna ${col + 1} (pralka ${machine}) bez daty`);
      }
    }

    // Hour rows until the block ends.
    let next = dayRow + 1;
    for (; next < rows.length; next++) {
      const startCol =
        timeCol >= 0 ? timeCol : rows[next].findIndex((v) => TIME_CELL.test(v.trim()));
      const time = startCol >= 0 ? cell(next, startCol).match(TIME_CELL) : null;
      if (!time) break;
      const hour = Number(time[1]);
      if (hour > 23 || time[2] !== "00") {
        warnings.push(`${tab}: wiersz ${next + 1} ma nieobsługiwaną godzinę ${time[0]}`);
        continue;
      }
      for (const { col, machine, date } of columns) {
        cells.push({ date, hour, machine, row: next, col, value: cell(next, col) });
      }
    }
    r = Math.max(next, r + 1);
  }
  return { cells, dates: [...dates].sort(), warnings };
}

// ---------------------------------------------------------------------------
// Writing: finding the cells of a booking (A1 notation)
// ---------------------------------------------------------------------------

/** 0 -> "A", 25 -> "Z", 26 -> "AA". */
export function columnLetter(index: number): string {
  let n = index + 1;
  let letters = "";
  while (n > 0) {
    const rest = (n - 1) % 26;
    letters = String.fromCharCode(65 + rest) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/** A tab name in A1 notation: always quoted, quotes doubled ("P1 - 2 from WINDOW" -> 'P1 - 2 from WINDOW'). */
export function quoteTab(tab: string): string {
  return `'${tab.replace(/'/g, "''")}'`;
}

/** "'P2 - 2 from the DOOR'!I14:I16" for 0-based rows/column. */
export function a1Range(tab: string, col: number, firstRow: number, lastRow = firstRow): string {
  const letter = columnLetter(col);
  const start = `${letter}${firstRow + 1}`;
  return `${quoteTab(tab)}!${firstRow === lastRow ? start : `${start}:${letter}${lastRow + 1}`}`;
}

export type SlotRequest = { date: string; machine: number; firstHour: number; hours: number };

export type LocatedSlot =
  | { ok: true; range: string; cells: ScheduleCell[] }
  | { ok: false; reason: "not_in_sheet" | "ambiguous" | "not_consecutive" };

/**
 * The cells of `hours` consecutive hours on one machine and day. The address is
 * worked out from the tab as it is now (week blocks move when new weeks are
 * added), never stored. Refuses anything it cannot place exactly.
 */
export function locateSlot(cells: ScheduleCell[], tab: string, request: SlotRequest): LocatedSlot {
  const wanted: ScheduleCell[] = [];
  for (let i = 0; i < request.hours; i++) {
    const hour = request.firstHour + i;
    const found = cells.filter((c) => c.date === request.date && c.machine === request.machine && c.hour === hour);
    if (found.length === 0) return { ok: false, reason: "not_in_sheet" };
    if (found.length > 1) return { ok: false, reason: "ambiguous" };
    wanted.push(found[0]);
  }
  if (wanted.length === 0) return { ok: false, reason: "not_in_sheet" };
  // One column, rows one under another: a single A1 range written in one request.
  const { col, row } = wanted[0];
  if (wanted.some((c, i) => c.col !== col || c.row !== row + i)) return { ok: false, reason: "not_consecutive" };
  return { ok: true, range: a1Range(tab, col, row, row + wanted.length - 1), cells: wanted };
}

/** The same across all schedule tabs: the machine must be in exactly one of them. */
export function locateInTabs(
  tabs: { name: string; cells: ScheduleCell[] }[],
  request: SlotRequest,
): LocatedSlot & { tab?: string } {
  const withMachine = tabs.filter((t) => t.cells.some((c) => c.machine === request.machine));
  if (withMachine.length === 0) return { ok: false, reason: "not_in_sheet" };
  if (withMachine.length > 1) return { ok: false, reason: "ambiguous" };
  const tab = withMachine[0];
  return { ...locateSlot(tab.cells, tab.name, request), tab: tab.name };
}

// ---------------------------------------------------------------------------
// Matching against known rooms
// ---------------------------------------------------------------------------

export type MatchedSlot = ParsedSlot & {
  normalized: string;
  roomCode: string | null;
  /**
   * "ignored": not a room number at all (e.g. "ss"); kept in the grid, never an issue.
   * "segment": matches several rooms ("405" -> 405A1, 405A2); a slot of all of them.
   */
  status: "ok" | "unknown" | "ignored" | "segment";
  /** Rooms of a "segment" slot, otherwise empty. */
  segmentRooms: string[];
};

export type SheetIssue = {
  normalized: string;
  exampleRaw: string;
  /** "segment" is listed for information (and an optional alias), not as unclear. */
  kind: "unknown" | "segment";
  candidates: string[];
  occurrences: number;
};

export function matchSlots(
  slots: ParsedSlot[],
  rooms: ReadonlySet<string>,
  aliases: ReadonlyMap<string, string>,
): { slots: MatchedSlot[]; issues: SheetIssue[]; unclear: number; duplicates: number } {
  const out: MatchedSlot[] = [];
  const issues = new Map<string, SheetIssue>();
  const seen = new Set<string>();
  let duplicates = 0;

  for (const slot of slots) {
    const key = `${slot.date}|${slot.hour}|${slot.machine}`;
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);

    const match = matchRoom(slot.raw, rooms, aliases);
    if (match.status === "empty") continue;
    if (match.status === "ok") {
      out.push({ ...slot, normalized: match.normalized, roomCode: match.room, status: "ok", segmentRooms: [] });
      continue;
    }
    if (match.status === "unknown" && !looksLikeRoom(match.normalized)) {
      out.push({ ...slot, normalized: match.normalized, roomCode: null, status: "ignored", segmentRooms: [] });
      continue;
    }
    const segmentRooms = match.status === "ambiguous" ? match.candidates : [];
    const status = match.status === "ambiguous" ? "segment" : "unknown";
    out.push({ ...slot, normalized: match.normalized, roomCode: null, status, segmentRooms });
    const issue = issues.get(match.normalized) ?? {
      normalized: match.normalized,
      exampleRaw: slot.raw,
      kind: status,
      candidates: segmentRooms,
      occurrences: 0,
    };
    issue.occurrences++;
    issues.set(match.normalized, issue);
  }
  const list = [...issues.values()];
  return { slots: out, issues: list, unclear: list.filter((i) => i.kind === "unknown").length, duplicates };
}
