/** "Zapisz pokój {room}" + { room: "215A" } -> "Zapisz pokój 215A" (also in the browser). */
export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}
