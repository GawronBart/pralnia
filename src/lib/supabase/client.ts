"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/lib/database.types";

/**
 * Supabase in the browser. Used to make the phone's anonymous account: called
 * from the phone, Supabase limits sign-ins per phone address instead of the
 * app's server. The session lands in cookies, like a server sign-in.
 */
export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
}
