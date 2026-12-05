// A fake Google for tests: the OAuth token endpoint (checks the service
// account's JWT signature) and the Sheets API calls of
// supabase/functions/_shared/google.ts, on an in-memory spreadsheet.
// Unit tests use it directly; later the e2e tests point the bookings function
// at it (GOOGLE_TOKEN_URL / SHEETS_API_BASE, local only).
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export type FakeTab = { title: string; sheetId: number; rows: string[][] };
export type FakeRequest = { method: string; path: string; range?: string; body?: unknown };

const TOKEN_AUDIENCE = "https://oauth2.googleapis.com/token";

function fromBase64Url(part: string): Uint8Array<ArrayBuffer> {
  const binary = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Parses "'Tab name'!E10:E12", "'Tab name'" or "Tab!E10" into 0-based bounds. */
export function parseA1(range: string): { tab: string; startRow?: number; endRow?: number; startCol?: number; endCol?: number } {
  const m = range.match(/^(?:'((?:[^']|'')+)'|([^'!]+))(?:!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?)?$/);
  if (!m) throw new Error(`bad range ${range}`);
  const tab = m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2];
  if (!m[3]) return { tab };
  const col = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  return {
    tab,
    startCol: col(m[3]),
    startRow: Number(m[4]) - 1,
    endCol: col(m[5] ?? m[3]),
    endRow: Number(m[6] ?? m[4]) - 1,
  };
}

export class FakeGoogle {
  readonly requests: FakeRequest[] = [];
  /** Called before each write; lets a test change a cell "by hand" at that moment. */
  beforeWrite: ((range: string) => void) | null = null;
  /** Called after each write, e.g. to overwrite a cell right after the app wrote it. */
  afterWrite: ((range: string) => void) | null = null;
  /** When set, every Sheets call answers with this HTTP status. */
  failWith: number | null = null;
  private server: Server | null = null;
  private tokens = new Set<string>();

  constructor(
    readonly spreadsheetId: string,
    readonly tabs: FakeTab[],
    private readonly publicKey: CryptoKey,
    private readonly clientEmail: string,
  ) {}

  get url(): string {
    const address = this.server?.address() as AddressInfo | null;
    if (!address) throw new Error("fake Google is not running");
    return `http://127.0.0.1:${address.port}`;
  }

  /** Value of a cell by A1 ("'P2 - 2 from the DOOR'!I14"). */
  cell(a1: string): string {
    const { tab, startRow, startCol } = parseA1(a1);
    return this.tab(tab).rows[startRow!]?.[startCol!] ?? "";
  }

  setCell(a1: string, value: string): void {
    const { tab, startRow, startCol } = parseA1(a1);
    this.write(tab, startRow!, startCol!, value);
  }

  private write(title: string, r: number, c: number, value: string): void {
    const rows = this.tab(title).rows;
    while (rows.length <= r) rows.push([]);
    while (rows[r].length <= c) rows[r].push("");
    rows[r][c] = value;
  }

  private tab(title: string): FakeTab {
    const tab = this.tabs.find((t) => t.title === title);
    if (!tab) throw new Error(`no tab ${title}`);
    return tab;
  }

  /** Port 0 picks a free one; the e2e tests use 4556 (see scripts/setup-google-test.mjs). */
  async start(port = 0): Promise<void> {
    this.server = createServer((req, res) => {
      this.handle(req)
        .then(({ status, body }) => {
          res.writeHead(status, { "Content-Type": "application/json" });
          res.end(JSON.stringify(body));
        })
        .catch((err) => {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: String(err) } }));
        });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    this.server = null;
  }

  private async handle(req: IncomingMessage): Promise<{ status: number; body: unknown }> {
    const url = new URL(req.url ?? "/", "http://fake");
    const raw = await new Promise<string>((resolve) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => resolve(data));
    });

    if (req.method === "POST" && url.pathname === "/token") {
      this.requests.push({ method: "POST", path: "/token" });
      return this.token(new URLSearchParams(raw));
    }

    const auth = req.headers.authorization ?? "";
    if (!this.tokens.has(auth.replace(/^Bearer /, ""))) {
      return { status: 401, body: { error: { message: "Request had invalid authentication credentials." } } };
    }
    if (this.failWith) return { status: this.failWith, body: { error: { message: "The service is currently unavailable." } } };
    const prefix = `/v4/spreadsheets/${this.spreadsheetId}`;
    if (!url.pathname.startsWith(prefix)) {
      return { status: 404, body: { error: { message: "Requested entity was not found." } } };
    }
    const rest = decodeURIComponent(url.pathname.slice(prefix.length));

    if (req.method === "GET" && rest === "") {
      this.requests.push({ method: "GET", path: "tabs" });
      return { status: 200, body: { sheets: this.tabs.map((t) => ({ properties: { title: t.title, sheetId: t.sheetId } })) } };
    }
    if (req.method === "GET" && rest === "/values:batchGet") {
      const ranges = url.searchParams.getAll("ranges");
      this.requests.push({ method: "GET", path: "batchGet", range: ranges.join(",") });
      return { status: 200, body: { valueRanges: ranges.map((r) => ({ range: r, values: this.read(r) })) } };
    }
    if (req.method === "PUT" && rest.startsWith("/values/")) {
      const range = rest.slice("/values/".length);
      const body = JSON.parse(raw) as { values: string[][] };
      if (url.searchParams.get("valueInputOption") !== "RAW") throw new Error("expected RAW");
      this.requests.push({ method: "PUT", path: "values", range, body });
      this.beforeWrite?.(range);
      const { tab, startRow, startCol } = parseA1(range);
      body.values.forEach((row, r) => row.forEach((value, c) => this.write(tab, startRow! + r, startCol! + c, value)));
      this.afterWrite?.(range);
      return { status: 200, body: { spreadsheetId: this.spreadsheetId, updatedRange: range } };
    }
    if (req.method === "POST" && rest === "/values:batchUpdate") {
      const body = JSON.parse(raw) as { valueInputOption: string; data: { range: string; values: string[][] }[] };
      if (body.valueInputOption !== "RAW") throw new Error("expected RAW");
      for (const d of body.data) {
        this.requests.push({ method: "POST", path: "batchUpdate", range: d.range, body: d });
        this.beforeWrite?.(d.range);
        const { tab, startRow, startCol } = parseA1(d.range);
        d.values.forEach((row, r) => row.forEach((value, c) => this.write(tab, startRow! + r, startCol! + c, value)));
      }
      return { status: 200, body: { spreadsheetId: this.spreadsheetId } };
    }
    return { status: 404, body: { error: { message: "unknown call" } } };
  }

  private async token(form: URLSearchParams): Promise<{ status: number; body: unknown }> {
    if (form.get("grant_type") !== "urn:ietf:params:oauth:grant-type:jwt-bearer") {
      return { status: 400, body: { error: "unsupported_grant_type" } };
    }
    const [header, claims, signature] = (form.get("assertion") ?? "").split(".");
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      this.publicKey,
      fromBase64Url(signature ?? ""),
      new TextEncoder().encode(`${header}.${claims}`),
    );
    const c = JSON.parse(new TextDecoder().decode(fromBase64Url(claims ?? "")));
    const now = Math.floor(Date.now() / 1000);
    if (!valid || c.iss !== this.clientEmail || c.aud !== TOKEN_AUDIENCE || c.exp <= now || c.exp - c.iat > 3600) {
      return { status: 400, body: { error: "invalid_grant", error_description: "Invalid JWT Signature." } };
    }
    const token = `fake-token-${this.tokens.size + 1}`;
    this.tokens.add(token);
    return { status: 200, body: { access_token: token, expires_in: 3599, token_type: "Bearer" } };
  }

  /** Like the API: trailing empty cells and rows are left out. */
  private read(range: string): string[][] {
    const { tab, startRow, endRow, startCol, endCol } = parseA1(range);
    const rows = this.tab(tab).rows;
    const r0 = startRow ?? 0;
    const r1 = endRow ?? rows.length - 1;
    const out: string[][] = [];
    for (let r = r0; r <= r1; r++) {
      const row = rows[r] ?? [];
      const slice = startCol === undefined ? [...row] : row.slice(startCol, endCol! + 1);
      while (slice.length && slice[slice.length - 1] === "") slice.pop();
      out.push(slice);
    }
    while (out.length && out[out.length - 1].length === 0) out.pop();
    return out;
  }
}

/**
 * A schedule tab laid out like the real one (title rows, then week blocks of
 * "nr.N" machine headers, "Od:/Do:" + day headers and hour rows 06:00–23:00)
 * for `weeks` weeks from the Monday `monday` (YYYY-MM-DD).
 */
export function scheduleTabRows(monday: string, machines: [number, number], weeks = 2): string[][] {
  const days = ["Pn.", "Wt.", "Śr.", "Cz.", "Pt.", "Sb.", "Nd."];
  const rows: string[][] = [["", "", "Pralnia DS3 / Laundry room DS3"], [], ["", "", "Opiekun pralni/laundry keeper"], []];
  for (let w = 0; w < weeks; w++) {
    const machineRow = ["", "", "", ""];
    const dayRow = ["", "", "Od:", "Do:"];
    for (let d = 0; d < 7; d++) {
      const date = new Date(`${monday}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + w * 7 + d);
      const label = `${String(date.getUTCDate()).padStart(2, "0")}.${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
      machineRow.push(`nr.${machines[0]}`, `nr.${machines[1]}`);
      dayRow.push(`${days[d]} ${label}`, "");
    }
    rows.push(machineRow, dayRow);
    for (let h = 6; h <= 23; h++) {
      rows.push(["", "", `${String(h).padStart(2, "0")}:00`, `${String((h + 1) % 24).padStart(2, "0")}:00`]);
    }
    rows.push([], ["", "", "Uwagi"]);
  }
  return rows;
}

/** A fresh RSA key pair in the format of a Google key file, for tests. */
export async function testServiceAccount(clientEmail = "pralnia-test@pralnia-test.iam.gserviceaccount.com") {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  let binary = "";
  for (const b of pkcs8) binary += String.fromCharCode(b);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(binary).replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----\n`;
  const keyFile = JSON.stringify({
    type: "service_account",
    project_id: "pralnia-test",
    private_key_id: "test-key-id",
    private_key: pem,
    client_email: clientEmail,
  });
  return { keyFile, publicKey: pair.publicKey, clientEmail };
}
