// Puts a real Google service account key (the JSON file from Google Cloud)
// into supabase/functions/.env for the local test on a copy of the sheet,
// and removes the fake Google of the e2e tests (GOOGLE_TOKEN_URL, SHEETS_API_BASE).
//   npm run setup:google-key -- "C:\path\to\key.json"
// Prints only variable names and the account's address, never the key.
// Undo with `npm run setup:google-test -- --force`. Restart Supabase afterwards.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const FUNCTIONS_ENV = "supabase/functions/.env";
const path = process.argv[2];
if (!path || !existsSync(path)) {
  console.error('Usage: npm run setup:google-key -- "C:\\path\\to\\key.json"');
  process.exit(1);
}

let key;
try {
  key = JSON.parse(readFileSync(path, "utf8"));
} catch {
  console.error("The file is not JSON. Download the key again as JSON.");
  process.exit(1);
}
if (key.type !== "service_account" || typeof key.client_email !== "string" || typeof key.private_key !== "string") {
  console.error("This is not a service account key (type, client_email, private_key).");
  process.exit(1);
}

const drop = new Set(["GOOGLE_SERVICE_ACCOUNT_KEY", "GOOGLE_TOKEN_URL", "SHEETS_API_BASE"]);
const lines = existsSync(FUNCTIONS_ENV)
  ? readFileSync(FUNCTIONS_ENV, "utf8")
      .split(/\r?\n/)
      .filter((line) => !drop.has(line.split("=")[0]))
  : ["# Edge Functions env (local dev only)"];
while (lines.length && lines[lines.length - 1] === "") lines.pop();
lines.push(`GOOGLE_SERVICE_ACCOUNT_KEY=${Buffer.from(JSON.stringify(key)).toString("base64")}`, "");
writeFileSync(FUNCTIONS_ENV, lines.join("\n"));

console.log(`Updated ${FUNCTIONS_ENV}: GOOGLE_SERVICE_ACCOUNT_KEY (removed GOOGLE_TOKEN_URL, SHEETS_API_BASE)`);
console.log(`Service account: ${key.client_email}`);
console.log("The e2e booking tests need the fake Google again: npm run setup:google-test -- --force");
console.log("Now restart Supabase (npm run db:stop && npm run db:start).");
