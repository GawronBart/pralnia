// Google service account access (OAuth 2.0 JWT bearer flow) and the few Sheets
// API calls the bookings need. Pure TypeScript on Web Crypto and fetch, so it
// runs in the Edge Functions (Deno) and in the unit tests (Node) alike.
// The key comes from the GOOGLE_SERVICE_ACCOUNT_KEY secret (the JSON file
// downloaded from Google Cloud); it never leaves the function.

export const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const SHEETS_API_BASE = "https://sheets.googleapis.com";

const REQUEST_TIMEOUT_MS = 15_000;

export type ServiceAccount = { clientEmail: string; privateKey: string; privateKeyId?: string };

/**
 * Reads the key file's JSON, as it is or base64-encoded (easier to keep on one
 * line in an env file); error messages never contain the key itself.
 */
export function parseServiceAccount(input: string): ServiceAccount {
  let data: Record<string, unknown>;
  try {
    const text = input.trim();
    data = JSON.parse(text.startsWith("{") ? text : new TextDecoder().decode(fromBase64(text)));
  } catch {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_KEY is not valid JSON");
  }
  const clientEmail = data.client_email;
  const privateKey = data.private_key;
  if (data.type !== "service_account" || typeof clientEmail !== "string" || typeof privateKey !== "string") {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_KEY is not a service account key (type, client_email, private_key)");
  }
  if (!privateKey.includes("BEGIN PRIVATE KEY")) {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_KEY has no PKCS#8 private key");
  }
  return {
    clientEmail,
    // Pasted by hand the line breaks sometimes stay escaped.
    privateKey: privateKey.replace(/\\n/g, "\n"),
    privateKeyId: typeof data.private_key_id === "string" ? data.private_key_id : undefined,
  };
}

export function base64Url(bytes: Uint8Array | string): string {
  const raw = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let binary = "";
  for (const b of raw) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/\s+/g, ""));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  return fromBase64(pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, ""));
}

/** The signed JWT ("assertion") exchanged for an access token; valid for one hour at most. */
export async function createAssertion(
  account: ServiceAccount,
  scope: string,
  nowSeconds: number,
  audience = GOOGLE_TOKEN_URL,
): Promise<string> {
  const header = { alg: "RS256", typ: "JWT", ...(account.privateKeyId ? { kid: account.privateKeyId } : {}) };
  const claims = { iss: account.clientEmail, scope, aud: audience, iat: nowSeconds, exp: nowSeconds + 3600 };
  const unsigned = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify(claims))}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(account.privateKey),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`;
}

/** A refused Google call: the status and Google's own explanation (never the token). */
export class GoogleApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "GoogleApiError";
  }
}

async function failure(res: Response, what: string): Promise<GoogleApiError> {
  const text = await res.text().catch(() => "");
  let detail = text.replace(/\s+/g, " ").trim();
  try {
    const parsed = JSON.parse(text);
    detail = parsed?.error?.message ?? parsed?.error_description ?? parsed?.error ?? detail;
  } catch {
    // not JSON: keep the text
  }
  return new GoogleApiError(res.status, `${what}: HTTP ${res.status}${detail ? ` ${String(detail).slice(0, 200)}` : ""}`);
}

export type SheetsOptions = {
  account: ServiceAccount;
  fetch?: typeof fetch;
  /** Local tests only: a fake Google (tests/support/fake-google.ts). */
  tokenUrl?: string;
  apiBase?: string;
  now?: () => number;
  /** How long one request may take (default 15 s). */
  timeoutMs?: number;
};

export type SheetTabInfo = { title: string; sheetId: number };

/** The Sheets API calls of the bookings, with an access token cached until shortly before it expires. */
export class GoogleSheets {
  private token: { value: string; expiresAt: number } | null = null;
  private readonly fetch: typeof fetch;
  private readonly tokenUrl: string;
  private readonly apiBase: string;
  private readonly now: () => number;
  private readonly timeoutMs: number;

  constructor(private readonly options: SheetsOptions) {
    this.fetch = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
    this.tokenUrl = options.tokenUrl ?? GOOGLE_TOKEN_URL;
    this.apiBase = (options.apiBase ?? SHEETS_API_BASE).replace(/\/$/, "");
    this.now = options.now ?? Date.now;
  }

  async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > this.now() + 60_000) return this.token.value;
    const assertion = await createAssertion(this.options.account, SHEETS_SCOPE, Math.floor(this.now() / 1000), GOOGLE_TOKEN_URL);
    const res = await this.fetch(this.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw await failure(res, "Google token");
    const body = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new GoogleApiError(502, "Google token: no access_token in the answer");
    this.token = { value: body.access_token, expiresAt: this.now() + (body.expires_in ?? 3600) * 1000 };
    return this.token.value;
  }

  private async call<T>(
    method: "GET" | "PUT" | "POST",
    path: string,
    what: string,
    body?: unknown,
    retried = false,
  ): Promise<T> {
    const res = await this.fetch(`${this.apiBase}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await this.accessToken()}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    // A cached token Google no longer accepts (revoked, key rotated): get a new one once.
    if (res.status === 401 && !retried) {
      await res.body?.cancel();
      this.token = null;
      return this.call(method, path, what, body, true);
    }
    if (!res.ok) throw await failure(res, what);
    return (await res.json()) as T;
  }

  /** Tab names and ids of a spreadsheet. */
  async listTabs(spreadsheetId: string): Promise<SheetTabInfo[]> {
    const fields = encodeURIComponent("sheets.properties(title,sheetId)");
    const data = await this.call<{ sheets?: { properties?: { title?: string; sheetId?: number } }[] }>(
      "GET",
      `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=${fields}`,
      "Sheets tabs",
    );
    return (data.sheets ?? [])
      .map((s) => ({ title: s.properties?.title ?? "", sheetId: s.properties?.sheetId ?? -1 }))
      .filter((t) => t.title !== "");
  }

  /** Several ranges at once, as displayed in the sheet (the same text the CSV export gives). */
  async getValues(spreadsheetId: string, ranges: string[]): Promise<string[][][]> {
    const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join("&");
    const data = await this.call<{ valueRanges?: { values?: unknown[][] }[] }>(
      "GET",
      `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${query}` +
        "&majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE",
      "Sheets read",
    );
    return ranges.map((_, i) =>
      (data.valueRanges?.[i]?.values ?? []).map((row) => row.map((v) => (v == null ? "" : String(v)))),
    );
  }

  /** Writes text as it is (RAW: "715" stays text, "1.10" never becomes a date). */
  async setValues(spreadsheetId: string, range: string, values: string[][]): Promise<void> {
    await this.call(
      "PUT",
      `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
      "Sheets write",
      { range, majorDimension: "ROWS", values },
    );
  }

  /** Several ranges in one request (e.g. clearing only the cells that are still ours). */
  async setManyValues(spreadsheetId: string, data: { range: string; values: string[][] }[]): Promise<void> {
    if (data.length === 0) return;
    await this.call(
      "POST",
      `/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
      "Sheets write",
      { valueInputOption: "RAW", data: data.map((d) => ({ ...d, majorDimension: "ROWS" })) },
    );
  }
}
