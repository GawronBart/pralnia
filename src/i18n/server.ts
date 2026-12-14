import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale } from "./config";
import { en } from "./dictionaries/en";
import { pl, type Dictionary } from "./dictionaries/pl";

const dictionaries: Record<Locale, Dictionary> = { pl, en };

/** The language chosen on this device (cookie), Polish by default. Memoized per request. */
export const getLocale = cache(async (): Promise<Locale> => {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
});

/** False on the first visit: the language has not been chosen on this device yet. */
export async function hasChosenLocale(): Promise<boolean> {
  return (await cookies()).has(LOCALE_COOKIE);
}

/** Texts in the current language (Server Components and Server Actions). */
export async function getDictionary(): Promise<Dictionary> {
  return dictionaries[await getLocale()];
}

export function dictionaryFor(locale: Locale): Dictionary {
  return dictionaries[locale];
}
