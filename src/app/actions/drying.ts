"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { PostgrestError } from "@supabase/supabase-js";
import { getCurrentProfile, requireAdmin, requireRoom } from "@/lib/auth";
import { discardPhoto, PhotoError, uploadPhoto } from "@/lib/photos";
import { createClient } from "@/lib/supabase/server";
import { getDictionary } from "@/i18n/server";
import { translateDbMessage } from "@/i18n/db-errors";
import type { Dictionary } from "@/i18n/dictionaries/pl";

export type ActionResult = { ok?: string; error?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Laundry hung up on the rack: one tap, the time comes from the DB. */
export async function hangLaundryAction(): Promise<ActionResult> {
  const [, t] = await Promise.all([requireRoom(), getDictionary()]);
  const supabase = await createClient();
  const { error } = await supabase.rpc("start_drying", {});
  if (error) return { error: dbMessage(error, t.drying.hangFailed, t) };
  // The home page asks to turn on notifications (reminders to collect the laundry).
  redirect("/?wywieszone=1");
}

/**
 * "Pranie zabrane" (after a confirmation in the app). Only the own room's: the
 * database would let an admin close any room's entry.
 */
export async function collectLaundryAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const [profile, t] = await Promise.all([requireRoom(), getDictionary()]);
  const m = t.drying;
  const sessionId = String(formData.get("session_id") ?? "");
  if (!UUID.test(sessionId)) return { error: m.unknownEntry };

  const supabase = await createClient();
  const { data: own, error: readError } = await supabase
    .from("drying_sessions")
    .select("id")
    .eq("id", sessionId)
    .eq("room_code", profile.roomCode)
    .maybeSingle();
  if (readError) return { error: m.collectFailed };
  if (!own) return { error: m.unknownEntry };
  const { error } = await supabase.rpc("collect_drying", { session_id: sessionId });
  if (error) return { error: dbMessage(error, m.collectFailed, t) };
  revalidatePath("/");
  return { ok: m.collected };
}

/**
 * "Cofnij" within 15 minutes of closing (checked by the database clock): the
 * entry hangs again and the empty-spot photo taken when closing is deleted.
 */
export async function undoCollectAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const [, t] = await Promise.all([requireRoom(), getDictionary()]);
  const m = t.drying;
  const sessionId = String(formData.get("session_id") ?? "");
  if (!UUID.test(sessionId)) return { error: m.unknownEntry };

  const supabase = await createClient();
  const { data: emptySpotPhoto, error } = await supabase.rpc("undo_collect", { session_id: sessionId });
  if (error) return { error: dbMessage(error, m.undoFailed, t) };
  if (emptySpotPhoto) await discardPhoto(emptySpotPhoto);
  revalidatePath("/");
  return { ok: m.undone };
}

/** "Pranie dalej wisi" for an entry closed in the last 48 hours. */
export async function reportStillHangingAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const [profile, t] = await Promise.all([getCurrentProfile(), getDictionary()]);
  const m = t.drying;
  const sessionId = String(formData.get("session_id") ?? "");
  if (!UUID.test(sessionId)) return { error: m.unknownEntry };
  const note = String(formData.get("note") ?? "").trim().slice(0, 300);

  let path: string | null = null;
  const photo = formData.get("photo");
  if (photo instanceof File && photo.size > 0) {
    try {
      path = await uploadPhoto(profile.id, photo);
    } catch (err) {
      return photoErrorResult(err, m);
    }
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("report_still_hanging", {
    session_id: sessionId,
    note: note || undefined,
    photo_path: path ?? undefined,
  });
  if (error) {
    if (path) await discardPhoto(path);
    return { error: dbMessage(error, m.reportFailed, t) };
  }
  revalidatePath("/suszarka");
  return { ok: m.reported };
}

/** Admin: put the laundry back on the rack, or dismiss the report. */
export async function resolveReportAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const reportId = String(formData.get("report_id") ?? "");
  const resolution = String(formData.get("resolution") ?? "");
  if (!UUID.test(reportId) || (resolution !== "reopened" && resolution !== "dismissed")) return;

  const supabase = await createClient();
  const { error } = await supabase.rpc("resolve_still_hanging", { report_id: reportId, resolution });
  // The admin panel is Polish, like the database messages.
  if (error) throw new Error(adminDbMessage(error, "Nie udało się rozpatrzyć zgłoszenia."));
  revalidatePath("/admin");
}

function photoErrorResult(err: unknown, m: Dictionary["drying"]): ActionResult {
  if (err instanceof PhotoError) {
    const messages = { missing: m.photoMissing, tooLarge: m.photoTooLarge, format: m.photoFormat };
    return { error: messages[err.problem] };
  }
  console.error("Photo upload failed", err);
  return { error: m.photoUploadFailed };
}

const USER_FACING = ["22023", "23505", "P0002", "42501"];

/** Our SQL functions raise Polish messages meant for the user; show those in the user's language. */
function dbMessage(error: PostgrestError, fallback: string, t: Dictionary): string {
  return (USER_FACING.includes(error.code) && translateDbMessage(error.message ?? "", t)) || fallback;
}

function adminDbMessage(error: PostgrestError, fallback: string): string {
  return USER_FACING.includes(error.code) && error.message ? error.message : fallback;
}
