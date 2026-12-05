// Languages of the resident-facing app. The choice lives in a cookie (no /en/...
// prefix in the URLs); after login it is copied to the profile for push and mail.
// Plain module: used by the proxy, server code and tests alike.

export const LOCALES = ["pl", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "pl";
export const LOCALE_COOKIE = "lang";
/** One year: the choice is not asked again on this device. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/**
 * Where to go after choosing a language: only a path inside this app
 * ("/login?powod=..."), never another site ("//evil.example", "https://...").
 * Browsers drop tabs and new lines from URLs ("/\t/evil" becomes "//evil"), so
 * control characters and backslashes are refused, and the result is the path
 * of the parsed URL, which must stay on our own origin.
 */
export function safeNextPath(value: unknown, fallback = "/login"): string {
  if (typeof value !== "string" || !value.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(value)) {
    return fallback;
  }
  const base = "http://app.invalid";
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return fallback;
  }
  if (url.origin !== base || url.pathname.startsWith("//")) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
