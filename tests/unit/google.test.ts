import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createAssertion,
  GoogleApiError,
  GoogleSheets,
  parseServiceAccount,
  SHEETS_SCOPE,
} from "@shared/google";
import { locateInTabs, parseCsv, scheduleCells } from "@shared/sheet";
import { FakeGoogle, parseA1, testServiceAccount } from "../support/fake-google";

const SPREADSHEET = "1fakeSpreadsheetIdForTests0000000000000000";
const P1 = "P1 - 2 from WINDOW";
const P2 = "P2 - 2 from the DOOR";

let account: Awaited<ReturnType<typeof testServiceAccount>>;
let google: FakeGoogle;

beforeAll(async () => {
  account = await testServiceAccount();
  const tab = (title: string, sheetId: number, file: string) => ({
    title,
    sheetId,
    rows: parseCsv(readFileSync(`tests/fixtures/sheet/${file}`, "utf8")),
  });
  google = new FakeGoogle(SPREADSHEET, [tab(P1, 0, "p1.csv"), tab(P2, 1, "p2.csv")], account.publicKey, account.clientEmail);
  await google.start();
});
afterAll(() => google.stop());

const client = (keyFile = account.keyFile) =>
  new GoogleSheets({ account: parseServiceAccount(keyFile), tokenUrl: `${google.url}/token`, apiBase: google.url });

describe("parseServiceAccount", () => {
  it("reads the key file Google gives", () => {
    expect(parseServiceAccount(account.keyFile)).toMatchObject({ clientEmail: account.clientEmail, privateKeyId: "test-key-id" });
  });

  it("repairs line breaks that stayed escaped when pasted", () => {
    const file = JSON.parse(account.keyFile);
    const pasted = JSON.stringify({ ...file, private_key: file.private_key.replace(/\n/g, "\\n") });
    expect(parseServiceAccount(pasted).privateKey).toBe(file.private_key);
  });

  it("explains a wrong secret without showing it", () => {
    expect(() => parseServiceAccount("-----BEGIN PRIVATE KEY----- abc")).toThrow("not valid JSON");
    expect(() => parseServiceAccount('{"type":"authorized_user"}')).toThrow("not a service account key");
    try {
      parseServiceAccount(JSON.stringify({ type: "service_account", client_email: "x", private_key: "secret-value" }));
    } catch (err) {
      expect(String(err)).not.toContain("secret-value");
    }
  });
});

describe("createAssertion", () => {
  it("signs the claims Google asks for with RS256", async () => {
    const jwt = await createAssertion(parseServiceAccount(account.keyFile), SHEETS_SCOPE, 1_800_000_000);
    const [header, claims, signature] = jwt.split(".");
    const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    expect(decode(header)).toEqual({ alg: "RS256", typ: "JWT", kid: "test-key-id" });
    expect(decode(claims)).toEqual({
      iss: account.clientEmail,
      scope: "https://www.googleapis.com/auth/spreadsheets",
      aud: "https://oauth2.googleapis.com/token",
      iat: 1_800_000_000,
      exp: 1_800_003_600,
    });
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      account.publicKey,
      Buffer.from(signature, "base64url"),
      new TextEncoder().encode(`${header}.${claims}`),
    );
    expect(valid).toBe(true);
  });
});

describe("GoogleSheets", () => {
  it("lists tabs and reads them through one token", async () => {
    const sheets = client();
    google.requests.length = 0;
    expect(await sheets.listTabs(SPREADSHEET)).toEqual([
      { title: P1, sheetId: 0 },
      { title: P2, sheetId: 1 },
    ]);
    const [p1, p2] = await sheets.getValues(SPREADSHEET, [`'${P1}'`, `'${P2}'`]);
    expect(p1.some((row) => row.includes("nr.1"))).toBe(true);
    expect(p2.some((row) => row.includes("nr.3"))).toBe(true);
    expect(google.requests.filter((r) => r.path === "/token")).toHaveLength(1);
  });

  it("writes a booking into the cell found from a fresh read, and nothing else", async () => {
    const sheets = client();
    const [rows] = await sheets.getValues(SPREADSHEET, [`'${P2}'`]);
    const located = locateInTabs([{ name: P2, cells: scheduleCells(rows, P2, "2026-10-16").cells }], {
      date: "2026-10-13",
      machine: 4,
      firstHour: 13,
      hours: 2,
    });
    expect(located.ok).toBe(true);
    if (!located.ok) return;
    expect(located.cells.every((c) => c.value === "")).toBe(true);

    const before = JSON.stringify(google.tabs);
    await sheets.setValues(SPREADSHEET, located.range, [["715A"], ["715A"]]);
    expect(google.cell("'P2 - 2 from the DOOR'!H17")).toBe("715A");
    expect(google.cell("'P2 - 2 from the DOOR'!H18")).toBe("715A");

    // Only those two cells changed.
    google.setCell("'P2 - 2 from the DOOR'!H17", "");
    google.setCell("'P2 - 2 from the DOOR'!H18", "");
    expect(JSON.stringify(google.tabs)).toBe(before);
  });

  it("gets a new token once when Google stops accepting the cached one", async () => {
    const sheets = client();
    await sheets.listTabs(SPREADSHEET);
    const restarted = new FakeGoogle(SPREADSHEET, google.tabs, account.publicKey, account.clientEmail);
    await restarted.start();
    const moved = new GoogleSheets({
      account: parseServiceAccount(account.keyFile),
      tokenUrl: `${restarted.url}/token`,
      apiBase: restarted.url,
    });
    // Same client object, token from another server: simulate by reusing its cached token.
    (moved as unknown as { token: unknown }).token = (sheets as unknown as { token: unknown }).token;
    expect(await moved.listTabs(SPREADSHEET)).toHaveLength(2);
    expect(restarted.requests.filter((r) => r.path === "/token")).toHaveLength(1);
    await restarted.stop();
  });

  it("reports a key Google does not accept", async () => {
    const other = await testServiceAccount(account.clientEmail);
    await expect(client(other.keyFile).listTabs(SPREADSHEET)).rejects.toThrow(/Google token: HTTP 400 Invalid JWT Signature/);
  });

  it("reports a spreadsheet the account cannot open", async () => {
    const err = await client().listTabs("1someOtherSpreadsheet000000000000000000").catch((e) => e);
    expect(err).toBeInstanceOf(GoogleApiError);
    expect(err.status).toBe(404);
  });
});

describe("fake Google A1 parsing", () => {
  it("understands quoted tabs and ranges", () => {
    expect(parseA1("'P2 - 2 from the DOOR'!H17:H19")).toEqual({ tab: P2, startCol: 7, startRow: 16, endCol: 7, endRow: 18 });
    expect(parseA1("'Kasi''s'")).toEqual({ tab: "Kasi's" });
  });
});
