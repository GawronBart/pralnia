import { describe, expect, it } from "vitest";
import { inviteTokenFrom } from "@/lib/invite-link";
import { matchRooms } from "@/components/room-choice";
import { accountLabel } from "@/lib/account-label";

describe("the group link pasted on /witaj", () => {
  it("gives the token from the whole link, also with text around it", () => {
    expect(inviteTokenFrom("https://pralnia-ds3.vercel.app/dolacz/AbCdEfGhIjKlMnOpQrStUv")).toBe("AbCdEfGhIjKlMnOpQrStUv");
    expect(inviteTokenFrom("  Link: http://localhost:3000/dolacz/lokalny-link-do-testow?x=1 ")).toBe(
      "lokalny-link-do-testow",
    );
    expect(inviteTokenFrom("AbCdEfGhIjKlMnOpQrStUv")).toBe("AbCdEfGhIjKlMnOpQrStUv");
  });

  it("gives nothing for text that is not a link", () => {
    expect(inviteTokenFrom("")).toBeNull();
    expect(inviteTokenFrom("pralnia")).toBeNull();
    expect(inviteTokenFrom("https://example.com/dolacz/krotki")).toBeNull();
  });
});

describe("room search", () => {
  const rooms = [
    { code: "103B", aliases: ["103B1"] },
    { code: "215A", aliases: [] },
    { code: "309B", aliases: ["309B1"] },
  ];

  it("finds a room by its code or by the sheet's name for it", () => {
    expect(matchRooms(rooms, "21").map((r) => r.code)).toEqual(["215A"]);
    expect(matchRooms(rooms, "103b1").map((r) => r.code)).toEqual(["103B"]);
    expect(matchRooms(rooms, " 309 b1").map((r) => r.code)).toEqual(["309B"]);
    expect(matchRooms(rooms, "")).toHaveLength(3);
    expect(matchRooms(rooms, "999")).toEqual([]);
  });
});

describe("accounts in the admin panel", () => {
  it("name a phone by its number and other accounts by email", () => {
    expect(accountLabel({ device_no: 17, email: null, invite_id: "x" })).toBe("urządzenie nr 17");
    expect(accountLabel({ device_no: 3, email: "s1@student.pg.edu.pl", invite_id: null })).toBe("s1@student.pg.edu.pl");
  });
});
