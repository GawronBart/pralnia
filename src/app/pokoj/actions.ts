"use server";

import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isValidRoomCode, normalizeRoom } from "@shared/rooms";
import { getDictionary } from "@/i18n/server";
import { translateDbMessage } from "@/i18n/db-errors";

export type RoomState = { error?: string };

export async function chooseRoomAction(_prev: RoomState, formData: FormData): Promise<RoomState> {
  const [profile, t] = await Promise.all([getCurrentProfile(), getDictionary()]);
  const code = normalizeRoom(String(formData.get("room") ?? ""));
  if (!isValidRoomCode(code)) return { error: t.room.invalid };

  if (code === profile.roomCode) redirect("/");

  const supabase = await createClient();
  // RLS limits this to the user's own row; triggers reject inactive rooms and
  // enforce the once-per-24-hours limit (the first choice is free).
  const { error } = await supabase
    .from("profiles")
    .update({ room_code: code })
    .eq("id", profile.id);
  if (error) {
    const translated = error.code === "P0001" && translateDbMessage(error.message ?? "", t);
    if (translated) return { error: translated };
    return {
      error:
        error.code === "23514" || error.code === "23503" ? t.room.notOnList : t.room.saveFailed,
    };
  }
  redirect("/");
}
