// Deletes laundry photos past the retention period (GDPR). Called hourly by
// pg_cron with the shared secret (verify_jwt is off, see config.toml and
// _shared/cron-auth.ts); it only removes photos that are already due.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { CRON_SECRET_HEADER, cronSecretMatches } from "../_shared/cron-auth.ts";

const BUCKET = "drying-photos";
const BATCH = 100;

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  if (!cronSecretMatches(req.headers.get(CRON_SECRET_HEADER), Deno.env.get("CRON_SECRET"))) {
    return new Response("Unauthorized", { status: 401 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  const { data: due, error } = await supabase.rpc("photos_due_for_purge", { max_rows: 500 });
  if (error) return json({ error: error.message }, 500);

  const paths = (due ?? []) as string[];
  const removed: string[] = [];
  for (let i = 0; i < paths.length; i += BATCH) {
    const chunk = paths.slice(i, i + BATCH);
    const { error: removeError } = await supabase.storage.from(BUCKET).remove(chunk);
    if (removeError) {
      console.error("purge-photos: remove failed", removeError.message);
      break;
    }
    removed.push(...chunk);
  }

  if (removed.length > 0) {
    const { error: forgetError } = await supabase.rpc("forget_purged_photos", { paths: removed });
    if (forgetError) return json({ error: forgetError.message, removed: removed.length }, 500);
  }
  return json({ due: paths.length, removed: removed.length });
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
