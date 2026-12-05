import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { book, cancel, type FlowDeps, type Rpc } from "@shared/booking-flow";
import { GoogleSheets, parseServiceAccount } from "@shared/google";
import { parseCsv } from "@shared/sheet";
import { FakeGoogle, testServiceAccount } from "../support/fake-google";

const SPREADSHEET = "1fakeSpreadsheetIdForTests0000000000000000";
const P1 = "P1 - 2 from WINDOW";
const P2 = "P2 - 2 from the DOOR";
const TODAY = "2026-10-16";
// Tuesday 13.10, machine 4, 13:00 and 14:00: column H, rows 17 and 18 of P2 (free in the fixture).
const SLOT = { date: "2026-10-13", machine: 4, firstHour: 13, hours: 2 };
const H17 = `'${P2}'!H17`;
const H18 = `'${P2}'!H18`;

let google: FakeGoogle;
let sheets: GoogleSheets;

/** A stand-in for the database functions: records calls, answers like the SQL. */
function fakeDb(room = "715A", status = "active") {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const answers: Record<string, { data?: unknown; error?: { message: string; code?: string } }> = {};
  const rpc: Rpc = async <T,>(fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    const answer = answers[fn];
    if (answer?.error) return { data: null, error: answer.error };
    if (fn === "begin_booking" || fn === "check_cancel_booking") {
      return {
        data: (answer?.data ?? {
          id: "b-1",
          room_code: room,
          slot_date: SLOT.date,
          first_hour: SLOT.firstHour,
          hours: SLOT.hours,
          machine: SLOT.machine,
          status: fn === "begin_booking" ? "pending" : status,
        }) as T,
        error: null,
      };
    }
    return { data: null, error: null };
  };
  return { rpc, calls, answers, names: () => calls.map((c) => c.fn) };
}

const deps = (rpc: Rpc): FlowDeps => ({ rpc, sheets, spreadsheetId: SPREADSHEET, today: TODAY });

beforeAll(async () => {
  const account = await testServiceAccount();
  const tab = (title: string, sheetId: number, file: string) => ({
    title,
    sheetId,
    rows: parseCsv(readFileSync(`tests/fixtures/sheet/${file}`, "utf8")),
  });
  google = new FakeGoogle(SPREADSHEET, [tab(P1, 0, "p1.csv"), tab(P2, 1, "p2.csv"), tab("Regulamin", 2, "p1.csv")], account.publicKey, account.clientEmail);
  await google.start();
  sheets = new GoogleSheets({ account: parseServiceAccount(account.keyFile), tokenUrl: `${google.url}/token`, apiBase: google.url });
});
afterAll(() => google.stop());
beforeEach(() => {
  google.setCell(H17, "");
  google.setCell(H18, "");
  google.beforeWrite = null;
  google.afterWrite = null;
  google.failWith = null;
  google.requests.length = 0;
});

describe("book", () => {
  it("writes the room into the cells found from a fresh read, then confirms", async () => {
    const db = fakeDb();
    expect(await book(deps(db.rpc), "u-1", SLOT)).toEqual({ ok: true, bookingId: "b-1" });
    expect([google.cell(H17), google.cell(H18)]).toEqual(["715A", "715A"]);
    expect(db.names()).toEqual(["begin_booking", "confirm_booking"]);
    expect(db.calls[0].args).toEqual({ user_id: "u-1", slot_date: "2026-10-13", first_hour: 13, hours: 2, machine: 4 });
    expect(db.calls[1].args).toEqual({ booking_id: "b-1", sheet_tab: P2 });
    // Only schedule tabs are read; one write, one read back.
    expect(google.requests.find((r) => r.path === "batchGet")?.range).toBe(`'${P1}','${P2}'`);
    expect(google.requests.filter((r) => r.method === "PUT")).toHaveLength(1);
  });

  it("refuses hours someone already took in the sheet, and writes nothing", async () => {
    google.setCell(H18, "702b");
    const db = fakeDb();
    expect(await book(deps(db.rpc), "u-1", SLOT)).toEqual({ ok: false, code: "taken" });
    expect([google.cell(H17), google.cell(H18)]).toEqual(["", "702b"]);
    expect(db.names()).toEqual(["begin_booking", "fail_booking"]);
    expect(db.calls[1].args.detail).toBe("W arkuszu już było: 14:00 702b");
    expect(google.requests.some((r) => r.method !== "GET" && r.path !== "/token")).toBe(false);
  });

  it("backs off when someone types into the same cell at the same moment", async () => {
    google.afterWrite = () => google.setCell(H18, "999");
    const db = fakeDb();
    expect(await book(deps(db.rpc), "u-1", SLOT)).toEqual({ ok: false, code: "taken" });
    // Our cell is cleared again, theirs stays.
    expect([google.cell(H17), google.cell(H18)]).toEqual(["", "999"]);
    expect(db.names()).toEqual(["begin_booking", "fail_booking"]);
  });

  it("refuses a day the sheet does not have", async () => {
    const db = fakeDb();
    expect(await book(deps(db.rpc), "u-1", { ...SLOT, date: "2026-11-30" })).toEqual({ ok: false, code: "not_in_sheet" });
    expect(db.names()).toEqual(["begin_booking", "fail_booking"]);
  });

  it("passes on the database's refusal without touching the sheet", async () => {
    const db = fakeDb();
    db.answers.begin_booking = { error: { message: "Ten termin już minął", code: "22023" } };
    expect(await book(deps(db.rpc), "u-1", SLOT)).toEqual({
      ok: false,
      code: "db",
      message: "Ten termin już minął",
      dbCode: "22023",
    });
    expect(google.requests).toHaveLength(0);
  });

  it("frees the hours when Google cannot be reached", async () => {
    google.failWith = 503;
    const db = fakeDb();
    expect(await book(deps(db.rpc), "u-1", SLOT)).toEqual({ ok: false, code: "sheet_error" });
    expect(db.names()).toEqual(["begin_booking", "fail_booking"]);
    expect(String(db.calls[1].args.detail)).toContain("HTTP 503");
  });

  it("clears the cells again when the database cannot confirm", async () => {
    const db = fakeDb();
    db.answers.confirm_booking = { error: { message: "Nie znaleziono zapisu", code: "P0002" } };
    expect(await book(deps(db.rpc), "u-1", SLOT)).toEqual({ ok: false, code: "sheet_error" });
    expect([google.cell(H17), google.cell(H18)]).toEqual(["", ""]);
  });
});

describe("cancel", () => {
  it("clears only the cells that still hold the room", async () => {
    google.setCell(H17, "715a"); // written by hand in another case: still the room
    google.setCell(H18, "702B"); // someone else took this hour meanwhile
    const db = fakeDb();
    expect(await cancel(deps(db.rpc), "u-1", "b-1")).toEqual({ ok: true, bookingId: "b-1" });
    expect([google.cell(H17), google.cell(H18)]).toEqual(["", "702B"]);
    expect(db.names()).toEqual(["check_cancel_booking", "finish_cancel_booking"]);
  });

  it("does not need the sheet for a booking that is no longer in it", async () => {
    const db = fakeDb("715A", "removed_in_sheet");
    expect(await cancel(deps(db.rpc), "u-1", "b-1")).toEqual({ ok: true, bookingId: "b-1" });
    expect(google.requests).toHaveLength(0);
  });

  it("finishes in the database when the week is gone from the sheet", async () => {
    const db = fakeDb();
    db.answers.check_cancel_booking = {
      data: { id: "b-1", room_code: "715A", slot_date: "2026-09-01", first_hour: 13, hours: 2, machine: 4, status: "active" },
    };
    expect(await cancel(deps(db.rpc), "u-1", "b-1")).toEqual({ ok: true, bookingId: "b-1" });
    expect(google.requests.some((r) => r.method === "POST" && r.path !== "/token")).toBe(false);
  });

  it("passes on the database's refusal and keeps the sheet as it is", async () => {
    google.setCell(H17, "715A");
    const db = fakeDb();
    db.answers.check_cancel_booking = { error: { message: "Wypisać się można było do 13.10 12:00.", code: "22023" } };
    expect(await cancel(deps(db.rpc), "u-1", "b-1")).toMatchObject({ ok: false, code: "db" });
    expect(google.cell(H17)).toBe("715A");
  });

  it("does not record a cancellation the sheet did not get", async () => {
    google.setCell(H17, "715A");
    google.failWith = 503;
    const db = fakeDb();
    expect(await cancel(deps(db.rpc), "u-1", "b-1")).toEqual({ ok: false, code: "sheet_error" });
    expect(db.names()).toEqual(["check_cancel_booking"]);
  });
});
