// Booking and cancelling with the sheet: the steps of the "bookings" Edge
// Function, with the database and the Sheets API passed in, so the whole flow
// is unit-tested against the fake Google (tests/unit/booking-flow.test.ts).
//
// Booking:    begin_booking (checks, holds the hours) -> fresh read of the tabs
//             -> cells free? -> write the room -> read again -> confirm_booking
//             (or fail_booking, clearing whatever of ours is there).
// Cancelling: check_cancel_booking -> fresh read -> clear only the cells that
//             still hold the room -> finish_cancel_booking.
import { normalizeRoom } from "./rooms.ts";
import { locateInTabs, SCHEDULE_TAB, scheduleCells, type ScheduleCell, type SlotRequest } from "./sheet.ts";

export type RpcResult<T> = { data: T | null; error: { message: string; code?: string } | null };
export type Rpc = <T>(fn: string, args: Record<string, unknown>) => Promise<RpcResult<T>>;

/** The part of GoogleSheets the flow uses (the fake Google implements the same calls). */
export type SheetsApi = {
  listTabs(spreadsheetId: string): Promise<{ title: string }[]>;
  getValues(spreadsheetId: string, ranges: string[]): Promise<string[][][]>;
  setValues(spreadsheetId: string, range: string, values: string[][]): Promise<void>;
  setManyValues(spreadsheetId: string, data: { range: string; values: string[][] }[]): Promise<void>;
};

export type FlowDeps = { rpc: Rpc; sheets: SheetsApi; spreadsheetId: string; today: string };

type Booking = {
  id: string;
  room_code: string;
  slot_date: string;
  first_hour: number;
  hours: number;
  machine: number;
  status: string;
};

/**
 * "db": a message from our SQL (Polish, translated by the app); "taken": the
 * sheet already has something there; "not_in_sheet": the sheet has no such
 * day / hour / machine (any more); "sheet_error": Google could not be reached
 * or refused (details in the booking for the admin, never shown to residents).
 */
export type FlowResult =
  | { ok: true; bookingId: string }
  | { ok: false; code: "db"; message: string; dbCode?: string }
  | { ok: false; code: "taken" | "not_in_sheet" | "sheet_error" };

async function readSchedule(deps: FlowDeps): Promise<{ name: string; cells: ScheduleCell[] }[]> {
  const tabs = (await deps.sheets.listTabs(deps.spreadsheetId)).filter((t) => SCHEDULE_TAB.test(t.title));
  if (tabs.length === 0) return [];
  const values = await deps.sheets.getValues(
    deps.spreadsheetId,
    tabs.map((t) => `'${t.title.replace(/'/g, "''")}'`),
  );
  return tabs.map((t, i) => ({ name: t.title, cells: scheduleCells(values[i], t.title, deps.today).cells }));
}

const isRoom = (value: string, room: string) => normalizeRoom(value) === room;
const short = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 300);

/** A cell range of single cells in A1 ("'Tab'!E10"), for clearing cells one by one. */
function cellRange(range: string, offset: number): string {
  const m = range.match(/^(.*!)([A-Z]+)(\d+)(?::[A-Z]+\d+)?$/);
  if (!m) throw new Error(`unexpected range ${range}`);
  return `${m[1]}${m[2]}${Number(m[3]) + offset}`;
}

export async function book(deps: FlowDeps, userId: string, request: SlotRequest): Promise<FlowResult> {
  const begun = await deps.rpc<Booking>("begin_booking", {
    user_id: userId,
    slot_date: request.date,
    first_hour: request.firstHour,
    hours: request.hours,
    machine: request.machine,
  });
  if (begun.error || !begun.data) {
    return { ok: false, code: "db", message: begun.error?.message ?? "", dbCode: begun.error?.code };
  }
  const booking = begun.data;
  const fail = async (code: "taken" | "not_in_sheet" | "sheet_error", detail: string): Promise<FlowResult> => {
    await deps.rpc("fail_booking", { booking_id: booking.id, detail: detail.slice(0, 300) });
    return { ok: false, code };
  };

  let range: string;
  let tab: string;
  try {
    const located = locateInTabs(await readSchedule(deps), request);
    if (!located.ok) return fail("not_in_sheet", `Arkusz: ${located.reason}`);
    const taken = located.cells.filter((c) => c.value !== "");
    if (taken.length > 0) {
      return fail("taken", `W arkuszu już było: ${taken.map((c) => `${c.hour}:00 ${c.value}`).join(", ")}`);
    }
    range = located.range;
    tab = located.tab!;
    await deps.sheets.setValues(deps.spreadsheetId, range, located.cells.map(() => [booking.room_code]));
  } catch (err) {
    return fail("sheet_error", short(err));
  }

  // Read back: someone may have typed into the same cells at the same moment.
  try {
    const [after] = await deps.sheets.getValues(deps.spreadsheetId, [range]);
    const values = Array.from({ length: request.hours }, (_, i) => after[i]?.[0] ?? "");
    if (values.every((v) => isRoom(v, booking.room_code))) {
      const confirmed = await deps.rpc("confirm_booking", { booking_id: booking.id, sheet_tab: tab });
      if (!confirmed.error) return { ok: true, bookingId: booking.id };
      await clearOurs(deps, range, values, booking.room_code);
      return fail("sheet_error", `confirm_booking: ${confirmed.error.message}`);
    }
    await clearOurs(deps, range, values, booking.room_code);
    return fail("taken", `Po zapisie w arkuszu: ${values.join(", ")}`);
  } catch (err) {
    return fail("sheet_error", `Po zapisie: ${short(err)}`);
  }
}

/** Clears the cells of `range` that still hold the room, leaving anyone else's entry. */
async function clearOurs(deps: FlowDeps, range: string, values: string[], room: string): Promise<void> {
  const ours = values.flatMap((v, i) => (isRoom(v, room) ? [{ range: cellRange(range, i), values: [[""]] }] : []));
  await deps.sheets.setManyValues(deps.spreadsheetId, ours);
}

export async function cancel(deps: FlowDeps, userId: string, bookingId: string): Promise<FlowResult> {
  const checked = await deps.rpc<Booking>("check_cancel_booking", { user_id: userId, booking_id: bookingId });
  if (checked.error || !checked.data) {
    return { ok: false, code: "db", message: checked.error?.message ?? "", dbCode: checked.error?.code };
  }
  const b = checked.data;

  // Only a booking that is (or may still be) in the sheet needs the sheet.
  if (b.status === "active" || b.status === "conflict" || b.status === "pending") {
    try {
      const located = locateInTabs(await readSchedule(deps), {
        date: b.slot_date,
        machine: b.machine,
        firstHour: b.first_hour,
        hours: b.hours,
      });
      // A week no longer in the sheet has nothing to clear.
      if (located.ok) {
        await clearOurs(deps, located.range, located.cells.map((c) => c.value), b.room_code);
      }
    } catch {
      return { ok: false, code: "sheet_error" };
    }
  }

  const finished = await deps.rpc("finish_cancel_booking", { user_id: userId, booking_id: bookingId });
  if (finished.error) return { ok: false, code: "db", message: finished.error.message, dbCode: finished.error.code };
  return { ok: true, bookingId };
}
