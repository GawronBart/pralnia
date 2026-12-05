import { describe, expect, it } from "vitest";
import {
  afterWashMessage,
  blockReminderMessage,
  bookingChangedAdminMessage,
  bookingChangedMessage,
  bookingWhen,
  escalationMessage,
  isAllowedPushEndpoint,
  isQuietTime,
  localMinutes,
  machinesText,
  quietEndsAt,
  reminderMessage,
  reportMessage,
  toLocale,
  type QuietHours,
} from "@shared/reminders";

const settings: QuietHours = {
  quietHoursStart: "23:00:00",
  quietHoursEnd: "07:00:00",
};

// 16.10.2026 is CEST (UTC+2): 10:00 Warsaw = 08:00Z.
const at = (iso: string) => new Date(iso);

// Quiet hours hold back reports to admins and booking changes; the evening
// reminders to collect laundry are timed in the database (evening_reminders.test.sql).
describe("quiet hours", () => {
  it("reads the local Warsaw time, also across the DST change", () => {
    expect(localMinutes(at("2026-10-16T08:00:00Z"))).toBe(10 * 60); // CEST
    expect(localMinutes(at("2026-10-26T08:00:00Z"))).toBe(9 * 60); // CET after 25.10
  });

  it("wraps past midnight", () => {
    expect(isQuietTime(at("2026-10-16T21:30:00Z"), settings)).toBe(true); // 23:30
    expect(isQuietTime(at("2026-10-16T03:00:00Z"), settings)).toBe(true); // 05:00
    expect(isQuietTime(at("2026-10-16T05:00:00Z"), settings)).toBe(false); // 07:00
    expect(isQuietTime(at("2026-10-16T20:59:00Z"), settings)).toBe(false); // 22:59
  });

  it("says when the quiet hours end, past midnight too", () => {
    expect(quietEndsAt(at("2026-10-16T21:30:20Z"), settings)).toEqual(at("2026-10-17T05:00:00Z")); // 23:30 -> 07:00
    expect(quietEndsAt(at("2026-10-16T03:15:00Z"), settings)).toEqual(at("2026-10-16T05:00:00Z")); // 05:15 -> 07:00
    expect(quietEndsAt(at("2026-10-16T10:00:00Z"), settings)).toBeNull();
    const none = { ...settings, quietHoursStart: "00:00", quietHoursEnd: "00:00" };
    expect(quietEndsAt(at("2026-10-16T22:00:00Z"), none)).toBeNull();
  });

  it("supports a same-day window and no window at all", () => {
    const day = { ...settings, quietHoursStart: "13:00", quietHoursEnd: "15:00" };
    expect(isQuietTime(at("2026-10-16T12:00:00Z"), day)).toBe(true); // 14:00
    expect(isQuietTime(at("2026-10-16T13:00:00Z"), day)).toBe(false); // 15:00
    const none = { ...settings, quietHoursStart: "00:00", quietHoursEnd: "00:00" };
    expect(isQuietTime(at("2026-10-16T22:00:00Z"), none)).toBe(false);
  });
});

describe("push endpoints", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QAbc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ])("accepts %s", (url) => expect(isAllowedPushEndpoint(url)).toBe(true));

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com.evil.com/x",
    "https://evil.com/fcm.googleapis.com/",
    "https://localhost/push",
    "http://kong:8000/rest/v1/",
  ])("refuses %s", (url) => expect(isAllowedPushEndpoint(url)).toBe(false));

  it("allows an explicit test prefix", () => {
    expect(isAllowedPushEndpoint("http://host.docker.internal:4555/push/1", ["http://host.docker.internal:4555/"])).toBe(
      true,
    );
    expect(isAllowedPushEndpoint("http://host.docker.internal:4555/push/1", [""])).toBe(false);
  });
});

describe("messages", () => {
  it("later reminders say the laundry is still there, under the same tag", () => {
    const first = reminderMessage("abc", "215A", 1410, "pl", 1);
    const later = reminderMessage("abc", "215A", 2130, "pl", 3);
    expect(first.title).toBe("Zabierz pranie z suszarki");
    expect(later.title).toBe("Pranie nadal wisi na suszarce");
    expect(later.body).toBe("Pranie pokoju 215A wisi już 35 h 30 min. Po zabraniu kliknij „Pranie zabrane”.");
    expect(later.tag).toBe(first.tag);
  });

  it("say how long the laundry has been hanging", () => {
    expect(reminderMessage("id", "215A", 750).body).toContain("12 h 30 min");
  });

  it("speak the resident's language; admin messages stay Polish", () => {
    expect(reminderMessage("id", "215A", 750, "en")).toMatchObject({
      title: "Collect your laundry from the rack",
      body: "Room 215A's laundry has been hanging for 12 h 30 min. After collecting it, tap “Laundry collected”.",
      locale: "en",
    });
    expect(reminderMessage("id", "215A", 750).locale).toBe("pl");
    expect(reminderMessage("id", "215A", 750, "en", 2).title).toBe("Laundry still on the rack");
    expect(escalationMessage("id", "215A", 1500, 3).locale).toBe("pl");
    expect(reportMessage("id", "215A", null).locale).toBe("pl");
    expect(toLocale("en")).toBe("en");
    expect(toLocale("de")).toBe("pl");
    expect(toLocale(null)).toBe("pl");
  });
});

describe("booking messages", () => {
  const b = { bookingId: "b1", room: "715A", date: "2026-10-21", firstHour: 14, hours: 2, machine: 3 };

  it("say which machine, day and hours", () => {
    expect(bookingWhen(b, "pl")).toBe("pralka 3, 21.10, 14:00-16:00");
    expect(bookingWhen(b, "en")).toBe("machine 3, 21.10, 14:00-16:00");
    expect(bookingWhen({ ...b, firstHour: 23, hours: 1 }, "pl")).toBe("pralka 3, 21.10, 23:00-24:00");
  });

  it("list the machines of a block", () => {
    expect(machinesText([3], "pl")).toBe("pralka 3");
    expect(machinesText([1, 3], "pl")).toBe("pralki 1 i 3");
    expect(machinesText([1, 2, 3], "pl")).toBe("pralki 1, 2 i 3");
    expect(machinesText([3], "en")).toBe("machine 3");
    expect(machinesText([1, 2, 3], "en")).toBe("machines 1, 2 and 3");
  });

  const block = { room: "715A", date: "2026-10-21", firstHour: 14, endHour: 16, machines: [1, 3], fromSheetOnly: false };

  it("remind the room before a block, with all its machines", () => {
    expect(blockReminderMessage(block, "pl")).toMatchObject({
      title: "Zbliża się termin prania Twojego pokoju",
      body: "Pokój 715A: pralki 1 i 3, 21.10, 14:00-16:00.",
      url: "/zapisy",
      tag: "blok-715A2026102114",
    });
    expect(blockReminderMessage({ ...block, machines: [3], fromSheetOnly: true }, "pl").body).toBe(
      "Pokój 715A: pralka 3, 21.10, 14:00-16:00 (z arkusza).",
    );
    expect(blockReminderMessage(block, "en")).toMatchObject({
      title: "Your room's laundry slot is coming up",
      body: "Room 715A: machines 1 and 3, 21.10, 14:00-16:00.",
    });
    // It stays until tapped and buzzes longer; the ones after the block do not.
    expect(blockReminderMessage(block, "pl")).toMatchObject({ requireInteraction: true, vibrate: [400, 200, 400, 200, 800] });
    expect(afterWashMessage(block, 0, 3, "pl").requireInteraction).toBeUndefined();
  });

  it("ask after a block whether the laundry is hung up, then again, then a last time", () => {
    const one = { ...block, machines: [3] };
    expect(afterWashMessage(one, 0, 3, "pl")).toMatchObject({
      title: "Pranie już wywieszone?",
      body: "Pralka 3, termin skończył się o 16:00. Kliknij „Wywieszam pranie”.",
      url: "/wywieszam",
      tag: "blok-715A2026102114",
      action: { action: "hang", title: "Wywieszam pranie" },
    });
    expect(afterWashMessage(one, 1, 3, "pl")).toMatchObject({
      title: "Pranie nadal w pralce?",
      body: "Pralka 3 czeka na następną osobę. Po wywieszeniu kliknij „Wywieszam pranie”.",
    });
    expect(afterWashMessage(block, 1, 3, "pl").body).toBe(
      "Pralki 1 i 3 czekają na następną osobę. Po wywieszeniu kliknij „Wywieszam pranie”.",
    );
    expect(afterWashMessage(one, 2, 3, "pl")).toMatchObject({
      title: "Ostatnie przypomnienie o praniu",
      body: "Pralka 3: termin skończył się o 16:00. Wyjmij pranie i kliknij „Wywieszam pranie”.",
    });
    // One tag per block: before and after, every repeat replaces the previous one on the phone.
    expect(new Set([0, 1, 2].map((seq) => afterWashMessage(one, seq, 3, "pl").tag))).toEqual(
      new Set([blockReminderMessage(one, "pl").tag]),
    );
    // With more repeats the middle ones ask again; only the last says it is the last.
    expect(afterWashMessage(one, 2, 5, "pl").title).toBe("Pranie nadal w pralce?");
    expect(afterWashMessage({ ...one, firstHour: 23, endHour: 24 }, 0, 3, "en")).toMatchObject({
      body: "Machine 3, your slot ended at 00:00. Tap “Hang up laundry”.",
      action: { action: "hang", title: "Hang up laundry" },
    });
    expect(afterWashMessage(block, 1, 3, "en").body).toBe(
      "Machines 1 and 3 are waiting for the next person. After hanging it up, tap “Hang up laundry”.",
    );
    expect(afterWashMessage(one, 2, 3, "en").title).toBe("Last reminder about your laundry");
  });

  it("tell the room what happened to the booking", () => {
    expect(bookingChangedMessage(b, "conflict", "pl").body).toBe(
      "Pokój 715A, pralka 3, 21.10, 14:00-16:00: w grafiku jest teraz w tym miejscu inny wpis. Sprawdź grafik.",
    );
    expect(bookingChangedMessage(b, "removed_in_sheet", "en").title).toBe("Your laundry booking was removed from the sheet");
    expect(bookingChangedMessage(b, "deleted", "pl").body).toContain("usunięty przez opiekuna suszarni");
  });

  it("tell admins in Polish, with what the sheet has instead", () => {
    expect(bookingChangedAdminMessage(b, "conflict", "W arkuszu: 999")).toMatchObject({
      title: "Konflikt zapisu z arkuszem",
      body: "Pokój 715A, pralka 3, 21.10, 14:00-16:00: W arkuszu: 999",
      url: "/admin/zapisy",
      locale: "pl",
    });
  });
});
