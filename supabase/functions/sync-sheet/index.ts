// Reads the schedule through the Google Sheets API with the app's service
// account (every tab named P<number>; the API is current at once, unlike the
// public CSV export) and stores it via apply_schedule(). Called every 30
// seconds by pg_cron and by the admin's "Synchronizuj teraz" button.
// verify_jwt is off, so the function checks the caller itself: pg_cron sends
// the shared secret (_shared/cron-auth.ts), the button an admin's token. It
// only re-reads the configured sheet, at most once per MIN_INTERVAL and never
// while a run is in progress, and skips work when nothing changed. A refused or slow API call ends the run
// as an error for the admin panel; the stored schedule stays as it was.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { CRON_SECRET_HEADER, cronSecretMatches } from "../_shared/cron-auth.ts";
import { GoogleApiError, GoogleSheets, parseServiceAccount } from "../_shared/google.ts";
import {
  localDate,
  matchSlots,
  parseScheduleRows,
  quoteTab,
  scheduleCells,
  SCHEDULE_TAB,
  spreadsheetId,
  type ParsedSlot,
} from "../_shared/sheet.ts";

const MIN_INTERVAL_SECONDS = 25;
const REQUEST_TIMEOUT_MS = 10_000;

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

// Kept while the worker lives, so its access token is reused between runs.
let sheets: GoogleSheets | null = null;
let accountEmail = "";
function googleSheets(): GoogleSheets {
  if (!sheets) {
    const key = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_KEY");
    if (!key) throw new Error("Brak klucza konta usługi (sekret GOOGLE_SERVICE_ACCOUNT_KEY).");
    const account = parseServiceAccount(key);
    accountEmail = account.clientEmail;
    sheets = new GoogleSheets({
      account,
      // Local tests only: the fake Google (scripts/setup-google-test.mjs). Never set these in production.
      tokenUrl: Deno.env.get("GOOGLE_TOKEN_URL") || undefined,
      apiBase: Deno.env.get("SHEETS_API_BASE") || undefined,
      timeoutMs: REQUEST_TIMEOUT_MS,
    });
  }
  return sheets;
}

/** What the admin panel shows when Google refuses or does not answer. */
function googleProblem(err: unknown): string | null {
  if (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError")) {
    return `Google nie odpowiedział w ${REQUEST_TIMEOUT_MS / 1000} s. Spróbujemy przy następnej synchronizacji.`;
  }
  if (!(err instanceof GoogleApiError)) return null;
  if (err.status === 403) return `Brak dostępu do arkusza: udostępnij go kontu ${accountEmail} jako Edytujący.`;
  if (err.status === 404) return "Nie ma takiego arkusza. Sprawdź link w Ustawieniach.";
  if (err.status === 429) return "Google: przekroczony limit zapytań. Spróbujemy przy następnej synchronizacji.";
  return `Google Sheets API: ${err.message}`;
}

/** pg_cron with the shared secret, or a logged-in admin (the "Synchronizuj teraz" button). */
async function allowed(req: Request): Promise<boolean> {
  if (cronSecretMatches(req.headers.get(CRON_SECRET_HEADER), Deno.env.get("CRON_SECRET"))) return true;
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!token) return false;
  const { data: auth, error } = await supabase.auth.getUser(token);
  if (error || !auth.user) return false;
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  return profile?.role === "admin";
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  if (!(await allowed(req))) return Response.json({ status: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const force = body?.force === true;

  // Atomic: concurrent calls cannot slip past the interval (see claim_sheet_sync).
  const { data: runId, error: claimError } = await supabase.rpc("claim_sheet_sync", {
    min_interval_seconds: MIN_INTERVAL_SECONDS,
  });
  if (claimError) {
    console.error("sync-sheet claim failed", claimError.message);
    return Response.json({ status: "error" }, { status: 500 });
  }
  if (runId === null) return Response.json({ status: "skipped" });

  try {
    const { data: previous } = await supabase
      .from("sheet_sync_runs")
      .select("content_hash")
      .in("status", ["ok", "unchanged"])
      .order("started_at", { ascending: false })
      .limit(1);
    const result = await sync(force ? null : previous?.[0]?.content_hash ?? null);
    await supabase
      .from("sheet_sync_runs")
      .update({ ...result, error: null, finished_at: new Date().toISOString() })
      .eq("id", runId);
    return Response.json({ status: result.status, tabs: result.tabs, slots: result.slots, issues: result.issues });
  } catch (err) {
    const message = googleProblem(err) ?? (err instanceof Error ? err.message : String(err));
    // Details are for the admin panel only; the public answer stays generic.
    await supabase
      .from("sheet_sync_runs")
      .update({ status: "error", error: message.slice(0, 500), finished_at: new Date().toISOString() })
      .eq("id", runId);
    return Response.json({ status: "error" }, { status: 500 });
  }
});

async function sync(lastHash: string | null) {
  const { data: settings, error } = await supabase.from("settings").select("sheet_url").single();
  if (error) throw error;
  const id = settings.sheet_url ? spreadsheetId(settings.sheet_url) : null;
  if (!id) throw new Error("Brak linku do arkusza w ustawieniach.");

  // Tabs P1, P2... (new ones are picked up automatically).
  const google = googleSheets();
  const tabs = (await google.listTabs(id))
    .filter((t) => SCHEDULE_TAB.test(t.title))
    .map((t) => ({ name: t.title, gid: String(t.sheetId) }));
  if (tabs.length === 0) throw new Error("W arkuszu nie ma zakładek z grafikiem (P1, P2...).");

  // Bookings confirmed before this moment are compared with what is read now.
  const readAt = new Date().toISOString();

  const [values, { data: rooms, error: roomsError }, { data: aliases, error: aliasError }] = await Promise.all([
    google.getValues(id, tabs.map((t) => quoteTab(t.name))),
    supabase.from("rooms").select("code"),
    supabase.from("room_aliases").select("normalized_raw, room_code"),
  ]);
  if (roomsError) throw roomsError;
  if (aliasError) throw aliasError;
  const roomCodes = (rooms ?? []).map((r) => r.code).sort();
  const aliasPairs = (aliases ?? []).map((a) => `${a.normalized_raw}=${a.room_code}`).sort();

  // Rooms and aliases are part of the fingerprint: after the admin adds rooms,
  // the next sync re-matches the unchanged sheet and settles old issues.
  const hash = await sha256(
    [...tabs.map((t, i) => `${t.gid}\n${JSON.stringify(values[i])}`), roomCodes.join(","), aliasPairs.join(",")].join("\n\u0000\n"),
  );
  const tabNames = tabs.map((t) => t.name);
  if (hash === lastHash) {
    // The stored schedule is still the sheet's: compare bookings with it.
    const { error: reconcileError } = await supabase.rpc("reconcile_bookings", { read_at: readAt });
    if (reconcileError) throw reconcileError;
    return { status: "unchanged" as const, tabs: tabNames, content_hash: hash, slots: 0, issues: 0 };
  }

  const today = localDate(new Date());
  const parsed: ParsedSlot[] = [];
  const dates = new Set<string>();
  // What can be booked: per day and machine, the first and last hour of the sheet.
  const columns = new Map<string, { slot_date: string; machine: number; first_hour: number; last_hour: number; sheet_tab: string }>();
  for (let i = 0; i < tabs.length; i++) {
    const rows = values[i];
    const tab = parseScheduleRows(rows, tabs[i].name, today);
    parsed.push(...tab.slots);
    tab.dates.forEach((d) => dates.add(d));
    tab.warnings.forEach((w) => console.warn(w));
    for (const cell of scheduleCells(rows, tabs[i].name, today).cells) {
      const key = `${cell.date}|${cell.machine}`;
      const column = columns.get(key);
      if (!column) {
        columns.set(key, { slot_date: cell.date, machine: cell.machine, first_hour: cell.hour, last_hour: cell.hour, sheet_tab: tabs[i].name.slice(0, 100) });
      } else {
        column.first_hour = Math.min(column.first_hour, cell.hour);
        column.last_hour = Math.max(column.last_hour, cell.hour);
      }
    }
  }

  const matched = matchSlots(
    parsed,
    new Set(roomCodes),
    new Map((aliases ?? []).map((a) => [a.normalized_raw, a.room_code])),
  );

  const { error: applyError } = await supabase.rpc("apply_schedule", {
    slots: matched.slots.map((s) => ({
      slot_date: s.date,
      hour: s.hour,
      machine: s.machine,
      raw_value: s.raw.slice(0, 100),
      normalized_value: s.normalized.slice(0, 100),
      room_code: s.roomCode,
      status: s.status,
      sheet_tab: s.tab.slice(0, 100),
      segment_rooms: s.segmentRooms,
    })),
    issues: matched.issues.map((i) => ({
      normalized_value: i.normalized.slice(0, 100),
      example_raw: i.exampleRaw.slice(0, 100),
      kind: i.kind,
      candidates: i.candidates,
      occurrences: i.occurrences,
    })),
    dates: [...dates],
    columns: [...columns.values()],
    read_at: readAt,
  });
  if (applyError) throw applyError;

  return {
    status: "ok" as const,
    tabs: tabNames,
    content_hash: hash,
    slots: matched.slots.length,
    // Segments are not unclear: only unknown values count as "do wyjaśnienia".
    issues: matched.unclear,
  };
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
