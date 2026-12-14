// "Nie teraz" on the prompt to turn on notifications: hidden on this device for a while.

/** Key in the browser's storage (this device only, nothing on the server). */
export const NUDGE_STORAGE_KEY = "pralnia:powiadomienia-ukryte-do";

const DAY_MS = 86_400_000;

/** 7 days; 30 when nothing changes by itself (blocked in the browser, an old iOS). */
export function nudgeHiddenUntil(status: string, now: number): number {
  return now + (status === "denied" || status === "ios-old" ? 30 : 7) * DAY_MS;
}

/** Whether a stored "hidden until" still applies. */
export function isNudgeHidden(stored: string | null, now: number): boolean {
  const until = Number(stored);
  return stored !== null && Number.isFinite(until) && until > now;
}
