// Puts the local secret pg_cron sends to the Edge Functions (x-cron-secret,
// Vault "cron_secret" in seed.sql) into supabase/functions/.env as CRON_SECRET.
// The value is the fixed local one from seed.sql, not a real secret.
// Local development only; production gets its own random secret.
// Restart Supabase afterwards (npm run db:stop && npm run db:start).
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const FUNCTIONS_ENV = "supabase/functions/.env";
const LOCAL_SECRET = "local-cron-secret-for-dev-only";

const lines = existsSync(FUNCTIONS_ENV)
  ? readFileSync(FUNCTIONS_ENV, "utf8")
      .split(/\r?\n/)
      .filter((line) => !line.startsWith("CRON_SECRET="))
  : ["# Edge Functions env (local dev only)"];
while (lines.length && lines[lines.length - 1] === "") lines.pop();
lines.push(`CRON_SECRET=${LOCAL_SECRET}`, "");
writeFileSync(FUNCTIONS_ENV, lines.join("\n"));
console.log(`Updated ${FUNCTIONS_ENV}: CRON_SECRET`);
