// Points the local "bookings" Edge Function at the fake Google of the e2e
// tests (tests/support/fake-google.ts on port 4556) with a throwaway test key.
// Prints only variable names, never values. Local development only.
//   supabase/functions/.env  <- GOOGLE_SERVICE_ACCOUNT_KEY (test key, base64 JSON),
//                               GOOGLE_TOKEN_URL, SHEETS_API_BASE (the fake Google)
//   .env.local               <- GOOGLE_TEST_PUBLIC_KEY, GOOGLE_TEST_CLIENT_EMAIL (for the fake Google)
// A real key put there by hand (for the test on a copy of the sheet) is kept
// unless --force is given. Restart Supabase afterwards (npm run db:stop && npm run db:start).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { webcrypto } from "node:crypto";

const APP_ENV = ".env.local";
const FUNCTIONS_ENV = "supabase/functions/.env";
const FAKE = "http://host.docker.internal:4556";
const CLIENT_EMAIL = "pralnia-e2e@pralnia-e2e.iam.gserviceaccount.com";
const force = process.argv.includes("--force");

function parse(path) {
  if (!existsSync(path)) return {};
  return Object.fromEntries(
    readFileSync(path, "utf8")
      .split(/\r?\n/)
      .map((line) => line.match(/^([A-Z0-9_]+)=(.*)$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2]]),
  );
}

function update(path, values, header) {
  const keys = new Set(Object.keys(values));
  const lines = existsSync(path)
    ? readFileSync(path, "utf8")
        .split(/\r?\n/)
        .filter((line) => !keys.has(line.split("=")[0]))
    : [header];
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  lines.push(...Object.entries(values).map(([k, v]) => `${k}=${v}`), "");
  writeFileSync(path, lines.join("\n"));
}

if (!existsSync(APP_ENV)) {
  console.error(`${APP_ENV} is missing. Run \`npm run setup:env\` first.`);
  process.exit(1);
}

const existing = parse(FUNCTIONS_ENV);
if (existing.GOOGLE_SERVICE_ACCOUNT_KEY && !existing.GOOGLE_TOKEN_URL && !force) {
  console.error(`${FUNCTIONS_ENV} has a real GOOGLE_SERVICE_ACCOUNT_KEY (no fake Google set). Use --force to replace it.`);
  process.exit(1);
}

const pair = await webcrypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
);
const pkcs8 = Buffer.from(await webcrypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64");
const spki = Buffer.from(await webcrypto.subtle.exportKey("spki", pair.publicKey)).toString("base64");
const keyFile = {
  type: "service_account",
  project_id: "pralnia-e2e",
  private_key_id: "e2e",
  private_key: `-----BEGIN PRIVATE KEY-----\n${pkcs8.replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----\n`,
  client_email: CLIENT_EMAIL,
};

update(
  FUNCTIONS_ENV,
  {
    GOOGLE_SERVICE_ACCOUNT_KEY: Buffer.from(JSON.stringify(keyFile)).toString("base64"),
    // e2e tests only; never set these in production.
    GOOGLE_TOKEN_URL: `${FAKE}/token`,
    SHEETS_API_BASE: FAKE,
  },
  "# Edge Functions env (local dev only)",
);
update(APP_ENV, { GOOGLE_TEST_PUBLIC_KEY: spki, GOOGLE_TEST_CLIENT_EMAIL: CLIENT_EMAIL }, "");

console.log(`Updated ${FUNCTIONS_ENV}: GOOGLE_SERVICE_ACCOUNT_KEY, GOOGLE_TOKEN_URL, SHEETS_API_BASE`);
console.log(`Updated ${APP_ENV}: GOOGLE_TEST_PUBLIC_KEY, GOOGLE_TEST_CLIENT_EMAIL`);
console.log("Now restart Supabase (npm run db:stop && npm run db:start).");
