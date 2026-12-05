// Shared by the app (@shared/duration) and Edge Functions.

/** 45 -> "45 min", 120 -> "2 h", 135 -> "2 h 15 min". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
