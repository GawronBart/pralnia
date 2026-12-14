import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/database.types";

export type Profile = {
  id: string;
  /** Empty for a phone that joined with the group link. */
  email: string | null;
  indexNo: string | null;
  roomCode: string | null;
  role: Database["public"]["Enums"]["user_role"];
  /** A phone that joined with the group link (no account with an email). */
  device: boolean;
  deviceNo: number;
};

/**
 * Data Access Layer entry point: the verified current user's profile.
 * Redirects to /witaj without a valid session (like the proxy). Memoized per request.
 */
export const getCurrentProfile = cache(async (): Promise<Profile> => {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) redirect("/witaj");

  // A token stays valid for up to an hour after the account is deleted or
  // access is revoked (phone blocked); RLS then hides everything, so check
  // first and clear the session instead of bouncing between "/" and "/witaj".
  const { data: status, error: statusError } = await supabase.rpc("current_user_access_status");
  // 42501: the request ran without a valid session (e.g. refresh refused).
  if (statusError?.code === "42501") redirect("/auth/wyloguj");
  if (statusError) throw new Error("Nie udało się sprawdzić dostępu.");
  if (status === "no_account") redirect("/auth/wyloguj");
  if (status === "blocked") redirect("/auth/wyloguj?powod=zablokowane");
  if (status !== "ok") redirect("/auth/wyloguj?powod=brak-dostepu");

  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, index_no, room_code, role, invite_id, device_no")
    .eq("id", userId)
    .single();
  if (error || !data) throw new Error("Nie udało się wczytać profilu.");

  return {
    id: data.id,
    email: data.email,
    indexNo: data.index_no,
    roomCode: data.room_code,
    role: data.role,
    device: data.invite_id !== null,
    deviceNo: data.device_no,
  };
});

/** Current profile that already has a room; otherwise sends the user to pick one. */
export async function requireRoom(): Promise<Profile & { roomCode: string }> {
  const profile = await getCurrentProfile();
  if (!profile.roomCode) redirect("/pokoj");
  return { ...profile, roomCode: profile.roomCode };
}

/** Current profile with the admin role; residents are sent to the home page. */
export async function requireAdmin(): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (profile.role !== "admin") redirect("/");
  return profile;
}
