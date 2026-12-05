import { describe, expect, it } from "vitest";
import {
  compareRoomCodes,
  looksLikeRoom,
  isValidRoomCode,
  matchRoom,
  normalizeRoom,
  parseRoomList,
} from "@shared/rooms";

describe("normalizeRoom", () => {
  it.each([
    ["215a", "215A"],
    ["215 A", "215A"],
    ["215A.", "215A"],
    ["112B.", "112B"],
    ["  215-a ", "215A"],
    ["215/A", "215A"],
    ["215", "215"],
    ["414A1", "414A1"],
    ["414 a 1", "414A1"],
    ["401a-2.", "401A2"],
    ["", ""],
    ["   ", ""],
    ["...", ""],
  ])("%j -> %j", (raw, expected) => {
    expect(normalizeRoom(raw)).toBe(expected);
  });

  it("keeps non-Latin letters so they stay invalid", () => {
    expect(normalizeRoom("215ą")).toBe("215Ą");
    expect(isValidRoomCode(normalizeRoom("215ą"))).toBe(false);
  });
});

describe("isValidRoomCode", () => {
  it.each(["1", "215", "215A", "112B", "414A1", "401A2", "404A1", "409A2", "406A2", "407A2"])(
    "accepts %j",
    (code) => {
      expect(isValidRoomCode(code)).toBe(true);
    },
  );

  it.each(["", "A", "215AB", "A215", "414A12", "414AB1", "414A1B", "POK215", "215a", "414a1"])(
    "rejects %j",
    (code) => {
      expect(isValidRoomCode(code)).toBe(false);
    },
  );
});

describe("matchRoom", () => {
  const rooms = new Set(["112B", "212A", "212B", "215A", "300", "401A1", "401A2", "414A1"]);

  it("matches letter+digit rooms after normalization", () => {
    expect(matchRoom("401 a 2", rooms)).toEqual({
      status: "ok",
      normalized: "401A2",
      room: "401A2",
      via: "exact",
    });
  });

  it("flags 401A as ambiguous when 401A1 and 401A2 exist", () => {
    expect(matchRoom("401A", rooms)).toEqual({
      status: "ambiguous",
      normalized: "401A",
      candidates: ["401A1", "401A2"],
    });
  });

  it("flags a bare number as ambiguous against letter+digit rooms", () => {
    expect(matchRoom("401", rooms)).toEqual({
      status: "ambiguous",
      normalized: "401",
      candidates: ["401A1", "401A2"],
    });
  });

  it("does not guess 414A from the only room 414A1", () => {
    expect(matchRoom("414 A", rooms)).toEqual({
      status: "ambiguous",
      normalized: "414A",
      candidates: ["414A1"],
    });
  });

  it("reports missing letter+digit rooms as unknown", () => {
    expect(matchRoom("401A3", rooms)).toMatchObject({ status: "unknown" });
    expect(matchRoom("401B", rooms)).toMatchObject({ status: "unknown" });
    expect(matchRoom("40", rooms)).toMatchObject({ status: "unknown" });
  });

  it("matches exact rooms after normalization", () => {
    expect(matchRoom("215 a.", rooms)).toEqual({
      status: "ok",
      normalized: "215A",
      room: "215A",
      via: "exact",
    });
    expect(matchRoom("300", rooms)).toMatchObject({ status: "ok", room: "300" });
  });

  it("flags a bare number with several lettered rooms as ambiguous", () => {
    expect(matchRoom("212", rooms)).toEqual({
      status: "ambiguous",
      normalized: "212",
      candidates: ["212A", "212B"],
    });
  });

  it("matches a bare number to the only room with that number", () => {
    expect(matchRoom("112", rooms)).toEqual({
      status: "ok",
      normalized: "112",
      room: "112B",
      via: "only-room",
    });
    expect(matchRoom("101", new Set(["101A", "102A", "1010A"]))).toMatchObject({ status: "ok", room: "101A" });
    expect(matchRoom("414", rooms)).toMatchObject({ status: "ok", room: "414A1" });
  });

  it("flags a bare number as ambiguous when several rooms share it", () => {
    expect(matchRoom("405", new Set(["405A1", "405A2"]))).toEqual({
      status: "ambiguous",
      normalized: "405",
      candidates: ["405A1", "405A2"],
    });
  });

  it("prefers an exact room over the longer forms", () => {
    expect(matchRoom("300", new Set(["300", "300A"]))).toMatchObject({ status: "ok", room: "300", via: "exact" });
  });

  it("does not treat longer numbers as candidates", () => {
    expect(matchRoom("21", rooms)).toEqual({ status: "unknown", normalized: "21" });
  });

  it("reports unknown rooms and garbage", () => {
    expect(matchRoom("999", rooms)).toMatchObject({ status: "unknown" });
    expect(matchRoom("215C", rooms)).toMatchObject({ status: "unknown" });
    expect(matchRoom("pralka zepsuta", rooms)).toMatchObject({ status: "unknown" });
  });

  it("reports empty cells", () => {
    expect(matchRoom("  ", rooms)).toEqual({ status: "empty", normalized: "" });
  });

  it("resolves through aliases before anything else", () => {
    const aliases = new Map([["212", "212B"]]);
    expect(matchRoom("212", rooms, aliases)).toEqual({
      status: "ok",
      normalized: "212",
      room: "212B",
      via: "alias",
    });
  });
});

describe("looksLikeRoom", () => {
  it("needs at least one digit", () => {
    expect(looksLikeRoom("215A")).toBe(true);
    expect(looksLikeRoom("999X")).toBe(true);
    expect(looksLikeRoom("SS")).toBe(false);
    expect(looksLikeRoom("PRALKAZEPSUTA")).toBe(false);
    expect(looksLikeRoom("")).toBe(false);
  });
});

describe("compareRoomCodes", () => {
  it("sorts numerically, then by letter", () => {
    expect(
      ["212B", "401A2", "101", "99", "401A1", "212A", "1000", "212", "401A"].sort(compareRoomCodes),
    ).toEqual(["99", "101", "212", "212A", "212B", "401A", "401A1", "401A2", "1000"]);
  });
});

describe("parseRoomList", () => {
  it("splits on new lines, commas, semicolons and tabs", () => {
    expect(parseRoomList("101\n102, 103;104\t105").valid).toEqual([
      "101",
      "102",
      "103",
      "104",
      "105",
    ]);
  });

  it("keeps '215 A' together but splits '101 102 103'", () => {
    expect(parseRoomList("215 A\n101 102 103").valid).toEqual([
      "215A",
      "101",
      "102",
      "103",
    ]);
    expect(parseRoomList("215 A 216 b").valid).toEqual(["215A", "216B"]);
  });

  it("parses letter+digit rooms, also typed with spaces", () => {
    expect(parseRoomList("414A1, 401A2\n404 A 1\n409 a-2 406A2 407 A 2").valid).toEqual([
      "414A1",
      "401A2",
      "404A1",
      "409A2",
      "406A2",
      "407A2",
    ]);
    expect(parseRoomList("414A12").invalid).toEqual(["414A12"]);
  });

  it("normalizes, deduplicates and reports invalid entries", () => {
    const result = parseRoomList("215a\n215 A\n215A.\npokój\n\n212AB");
    expect(result.valid).toEqual(["215A"]);
    expect(result.invalid).toEqual(["pokój", "212AB"]);
  });

  it("handles Windows line endings and blank input", () => {
    expect(parseRoomList("101\r\n102\r\n").valid).toEqual(["101", "102"]);
    expect(parseRoomList("   ")).toEqual({ valid: [], invalid: [] });
  });
});
