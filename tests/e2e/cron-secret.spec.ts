import { expect, test } from "@playwright/test";
import { residentToken } from "./fake-sheet";
import { CRON_HEADERS, freshRoom, psql } from "./helpers";

// The functions pg_cron calls answer only with the shared secret (sync-sheet
// also to an admin's token, see sheet.spec.ts for the button).

const FUNCTIONS = "http://127.0.0.1:54321/functions/v1";
const CRON_FUNCTIONS = ["reminders", "sync-sheet", "purge-photos"];

for (const name of CRON_FUNCTIONS) {
  test(`${name}: refused without the secret or with a wrong one`, async () => {
    const none = await fetch(`${FUNCTIONS}/${name}`, { method: "POST", body: "{}" });
    expect(none.status).toBe(401);
    const wrong = await fetch(`${FUNCTIONS}/${name}`, {
      method: "POST",
      headers: { "x-cron-secret": "local-cron-secret-for-dev-onlX" },
      body: "{}",
    });
    expect(wrong.status).toBe(401);
  });
}

test("sync-sheet: refused to a phone's token", async () => {
  const { token } = await residentToken(await freshRoom());
  const res = await fetch(`${FUNCTIONS}/sync-sheet`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ force: true }),
  });
  expect(res.status).toBe(401);
});

test("the secret lets the call through", async () => {
  const res = await fetch(`${FUNCTIONS}/reminders`, { method: "POST", headers: CRON_HEADERS });
  expect(res.status).toBe(200);
});

test("pg_cron's call (invoke_edge_function) carries the secret from Vault", async () => {
  const id = psql("select public.invoke_edge_function('reminders')");
  expect(id).toMatch(/^\d+$/);
  let status = "";
  for (let attempt = 0; attempt < 40 && !status; attempt++) {
    await new Promise((r) => setTimeout(r, 250));
    status = psql(`select coalesce(status_code::text, '') from net._http_response where id = ${id}`);
  }
  expect(status).toBe("200");
});
