// The functions pg_cron calls (reminders, sync-sheet, purge-photos) run without
// a user token (verify_jwt is off), so they ask for a shared secret instead:
// pg_cron sends it in the x-cron-secret header (Vault secret "cron_secret",
// see invoke_edge_function) and the functions compare it with their
// CRON_SECRET. Without CRON_SECRET set nothing passes.

export const CRON_SECRET_HEADER = "x-cron-secret";

/** Whether `given` is the secret; compared in constant time for equal lengths. */
export function cronSecretMatches(given: string | null | undefined, secret: string | null | undefined): boolean {
  if (!secret || secret.length < 16 || !given || given.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < secret.length; i++) diff |= secret.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
