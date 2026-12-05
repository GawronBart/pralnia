import type { NextRequest } from "next/server";
import { PHOTO_BUCKET } from "@/lib/account";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Serves a laundry photo. The row is read with the user's own client, so RLS
 * decides who may see it (own room, own report, or admin); only then is the
 * file fetched from the private bucket. Storage URLs never reach the browser.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/zdjecie/[rodzaj]/[id]">) {
  const { rodzaj, id } = await ctx.params;
  if (!UUID.test(id)) return notFound();

  const supabase = await createClient();
  let path: string | null = null;
  if (rodzaj === "pranie" || rodzaj === "puste") {
    const { data } = await supabase
      .from("drying_sessions")
      .select("photo_path, collected_photo_path")
      .eq("id", id)
      .maybeSingle();
    path = (rodzaj === "pranie" ? data?.photo_path : data?.collected_photo_path) ?? null;
  } else if (rodzaj === "zgloszenie") {
    const { data } = await supabase
      .from("still_hanging_reports")
      .select("photo_path")
      .eq("id", id)
      .maybeSingle();
    path = data?.photo_path ?? null;
  }
  if (!path) return notFound();

  const { data: file, error } = await createAdminClient().storage.from(PHOTO_BUCKET).download(path);
  if (error || !file) return notFound();

  return new Response(file, {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function notFound() {
  return new Response("Nie znaleziono zdjęcia", { status: 404 });
}
