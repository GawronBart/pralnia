import "server-only";
import { headers } from "next/headers";

/**
 * This app's own address as the browser used it (https://pralnia-ds3.vercel.app,
 * http://localhost:3000). Supabase Auth only returns to addresses on its list
 * of redirect URLs, so a forged Host header leads nowhere.
 */
export async function appOrigin(): Promise<string> {
  const h = await headers();
  const origin = h.get("origin");
  if (origin && /^https?:\/\/[^/]+$/.test(origin)) return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
