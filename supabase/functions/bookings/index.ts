// Booking and cancelling laundry slots, written into the schedule sheet.
// Called by the app with the user's access token (verify_jwt is on); the
// person is taken from the verified token, never from the request body.
// Uses the Google service account key (GOOGLE_SERVICE_ACCOUNT_KEY), like sync-sheet.
//   POST { action: "book", date: "YYYY-MM-DD", machine, firstHour, hours }
//   POST { action: "cancel", bookingId }   (admins also remove other rooms' bookings)
// Answers 200 with a FlowResult from ../_shared/booking-flow.ts.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { book, cancel, type Rpc } from "../_shared/booking-flow.ts";
import { GoogleSheets, parseServiceAccount } from "../_shared/google.ts";
import { localDate, spreadsheetId } from "../_shared/sheet.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const rpc: Rpc = async (fn, args) => {
  const { data, error } = await supabase.rpc(fn, args);
  return { data, error: error ? { message: error.message, code: error.code } : null };
};

let sheets: GoogleSheets | null = null;
function googleSheets(): GoogleSheets {
  if (!sheets) {
    const key = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_KEY");
    if (!key) throw new Error("GOOGLE_SERVICE_ACCOUNT_KEY is not set");
    sheets = new GoogleSheets({
      account: parseServiceAccount(key),
      // Local tests only: the fake Google (scripts/setup-google-test.mjs). Never set these in production.
      tokenUrl: Deno.env.get("GOOGLE_TOKEN_URL") || undefined,
      apiBase: Deno.env.get("SHEETS_API_BASE") || undefined,
    });
  }
  return sheets;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const int = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const { data: auth, error: authError } = await supabase.auth.getUser(token);
  if (authError || !auth.user) return Response.json({ ok: false, code: "unauthorized" }, { status: 401 });
  const userId = auth.user.id;

  const body = await req.json().catch(() => null);
  const isBook =
    body?.action === "book" && DATE.test(body.date ?? "") && int(body.machine, 1, 9) &&
    int(body.firstHour, 0, 23) && int(body.hours, 1, 18);
  const isCancel = body?.action === "cancel" && UUID.test(body.bookingId ?? "");
  if (!isBook && !isCancel) return Response.json({ ok: false, code: "bad_request" }, { status: 400 });

  try {
    const { data: settings, error } = await supabase.from("settings").select("sheet_url").single();
    if (error) throw error;
    const id = settings.sheet_url ? spreadsheetId(settings.sheet_url) : null;
    if (!id) throw new Error("No sheet link in the settings");
    const deps = { rpc, sheets: googleSheets(), spreadsheetId: id, today: localDate(new Date()) };

    const result = isBook
      ? await book(deps, userId, { date: body.date, machine: body.machine, firstHour: body.firstHour, hours: body.hours })
      : await cancel(deps, userId, body.bookingId);
    if (!result.ok && result.code === "sheet_error") console.error("bookings: sheet error", body.action);
    return Response.json(result);
  } catch (err) {
    // Missing key or link, database down: the details stay in the logs.
    console.error("bookings failed", err instanceof Error ? err.message : String(err));
    return Response.json({ ok: false, code: "sheet_error" });
  }
});
