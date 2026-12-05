import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export const PHOTO_BUCKET = "drying-photos";

/** Removes every photo the user uploaded (all stored under "<userId>/"). */
async function deleteUserPhotos(admin: ReturnType<typeof createAdminClient>, userId: string) {
  const bucket = admin.storage.from(PHOTO_BUCKET);
  for (;;) {
    const { data, error } = await bucket.list(userId, { limit: 1000 });
    if (error) throw new Error(`Listing photos failed: ${error.message}`);
    if (!data || data.length === 0) return;
    const { error: removeError } = await bucket.remove(data.map((f) => `${userId}/${f.name}`));
    if (removeError) throw new Error(`Removing photos failed: ${removeError.message}`);
  }
}

/**
 * GDPR account deletion: photos first (Storage does not cascade), then the
 * auth user, which cascades to the profile. Callers must have verified that
 * `userId` is the logged-in user.
 */
export async function deleteAccount(userId: string): Promise<void> {
  const admin = createAdminClient();
  await deleteUserPhotos(admin, userId);
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) throw new Error(`Deleting user failed: ${error.message}`);
}
