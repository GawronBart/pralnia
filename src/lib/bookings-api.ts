import "server-only";
import { createClient } from "@/lib/supabase/server";
import { flowResultFrom, type FlowResult } from "@/lib/booking-errors";

export { bookingErrorText, type FlowResult } from "@/lib/booking-errors";

/** The "bookings" Edge Function, as the logged-in person (it checks the token). Null without a session. */
export async function callBookings(body: Record<string, unknown>): Promise<FlowResult | null> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return null;
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/bookings`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const answer: unknown = await res.json().catch(() => null);
    const result = flowResultFrom(res.status, answer);
    if (result.ok === false && result.code === "unavailable") console.error("Bookings function not available", res.status);
    return result;
  } catch (err) {
    // Not reachable at all (local Supabase without the functions, a timeout).
    console.error("Bookings function failed", err);
    return { ok: false, code: "unavailable" };
  }
}
