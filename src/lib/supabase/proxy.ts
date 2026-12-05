import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_COOKIE } from "@/i18n/config";

/** Paths reachable without a session. */
const PUBLIC_PATHS = ["/witaj", "/login", "/auth", "/jezyk", "/dolacz"];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Refreshes the auth cookies on every request and does an optimistic redirect
 * for logged-out users. Real authorization happens in src/lib/auth.ts and RLS.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
          Object.entries(headers ?? {}).forEach(([key, value]) =>
            response.headers.set(key, value),
          );
        },
      },
    },
  );

  // Do not run code between createServerClient and getClaims(): it refreshes
  // the session, and skipping it logs users out at random.
  const { data } = await supabase.auth.getClaims();
  const loggedIn = Boolean(data?.claims);
  const { pathname } = request.nextUrl;

  // A phone without the app: the way in is the link from the group (/witaj says so).
  if (!loggedIn && !isPublic(pathname)) {
    return redirectKeepingCookies(request, response, "/witaj");
  }
  const entry = pathname === "/login" || pathname === "/witaj" || pathname.startsWith("/dolacz/");
  if (loggedIn && entry) {
    return redirectKeepingCookies(request, response, "/");
  }
  // First visit on this device (also from the group link): choose the language first.
  if (entry && !request.cookies.has(LOCALE_COOKIE)) {
    return redirectKeepingCookies(request, response, "/jezyk", {
      next: `${pathname}${request.nextUrl.search}`,
    });
  }
  return response;
}

function redirectKeepingCookies(
  request: NextRequest,
  from: NextResponse,
  path: string,
  search: Record<string, string> = {},
) {
  const url = request.nextUrl.clone();
  url.pathname = path;
  url.search = new URLSearchParams(search).toString();
  const redirect = NextResponse.redirect(url);
  from.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  return redirect;
}
