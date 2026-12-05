import { pl, type Dictionary } from "./dictionaries/pl";
import { fill } from "./fill";

type Key = keyof Dictionary["dbErrors"];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Each Polish message as a pattern; "{name}" placeholders capture the value. */
const PATTERNS = (Object.keys(pl.dbErrors) as Key[]).map((key) => {
  const names: string[] = [];
  const source = pl.dbErrors[key]
    .split(/\{(\w+)\}/)
    .map((part, i) => (i % 2 ? (names.push(part), "(.+?)") : escape(part)))
    .join("");
  return { key, names, regex: new RegExp(`^${source}$`) };
});

/**
 * A message raised by our SQL functions (always Polish) in the user's language,
 * or null when it is not one of the messages meant for residents.
 */
export function translateDbMessage(message: string, t: Dictionary): string | null {
  for (const { key, names, regex } of PATTERNS) {
    const match = regex.exec(message.trim());
    if (match) return fill(t.dbErrors[key], Object.fromEntries(names.map((name, i) => [name, match[i + 1]])));
  }
  return null;
}
