import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

const REASONS = new Set(["brak-dostepu", "zablokowane", "konto-usuniete"]);

/**
 * Clears the session and goes to /witaj (which says why). Used when a still-valid
 * token belongs to an account that no longer exists or is blocked, which would
 * otherwise bounce between "/" and "/witaj".
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  // Removes the local session even when the server no longer knows the user.
  await supabase.auth.signOut({ scope: "local" });

  const target = new URL("/witaj", request.url);
  const reason = request.nextUrl.searchParams.get("powod");
  if (reason && REASONS.has(reason)) target.searchParams.set("powod", reason);

  const response = NextResponse.redirect(target);
  for (const cookie of request.cookies.getAll()) {
    if (cookie.name.startsWith("sb-")) response.cookies.delete(cookie.name);
  }
  return response;
}
