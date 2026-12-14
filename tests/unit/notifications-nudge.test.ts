import { describe, expect, it } from "vitest";
import { isNudgeHidden, nudgeHiddenUntil } from "@/lib/notifications-nudge";

const DAY = 86_400_000;
const now = Date.UTC(2026, 9, 24, 12);

describe("nudgeHiddenUntil", () => {
  it("hides the prompt for 7 days", () => {
    expect(nudgeHiddenUntil("off", now)).toBe(now + 7 * DAY);
    expect(nudgeHiddenUntil("ios-install", now)).toBe(now + 7 * DAY);
  });

  it("hides it for 30 days when notifications are blocked", () => {
    expect(nudgeHiddenUntil("denied", now)).toBe(now + 30 * DAY);
    expect(nudgeHiddenUntil("ios-old", now)).toBe(now + 30 * DAY);
  });
});

describe("isNudgeHidden", () => {
  it("applies until the stored time", () => {
    expect(isNudgeHidden(String(now + 1), now)).toBe(true);
    expect(isNudgeHidden(String(now), now)).toBe(false);
    expect(isNudgeHidden(String(now - DAY), now)).toBe(false);
  });

  it("ignores a missing or broken value", () => {
    expect(isNudgeHidden(null, now)).toBe(false);
    expect(isNudgeHidden("", now)).toBe(false);
    expect(isNudgeHidden("soon", now)).toBe(false);
  });
});
