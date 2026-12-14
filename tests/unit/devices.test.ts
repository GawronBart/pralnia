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

  it("gives the token however the link was copied", () => {
    const token = "04Os04CB7GQsU9Jf_gAnfQ";
    const link = `https://pralnia-ds3.vercel.app/dolacz/${token}`;
    const encoded = encodeURIComponent(`${link}?fbclid=XYZ`);
    for (const pasted of [
      `${link}?fbclid=XYZ`,
      `${link}/`,
      `${link}/?fbclid=XYZ&utm_source=a%2Fb`,
      `\u200b ${link}\u00a0`,
      `Zapisy: ${link}.`,
      `Link do pralni (${link}) 100% działa\nzapraszam`,
      `pralnia-ds3.vercel.app/dolacz/${token}`,
      `${link.slice(0, -8)}\u200b${link.slice(-8)}`,
      `https://pralnia-ds3.vercel.app/dolacz/\n${token}`,
      link.replace("dolacz", "Dolacz"),
      `https://l.facebook.com/l.php?u=${encoded}&h=AT0`,
      `https://l.facebook.com/l.php?u=${encodeURIComponent(encoded)}`,
      `https://pralnia-ds3.vercel.app/jezyk?next=%2Fdolacz%2F${token}%3Ffbclid%3DXYZ`,
      `\u2066${token}\u2069 `,
    ]) {
      expect(inviteTokenFrom(pasted), pasted).toBe(token);
    }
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
