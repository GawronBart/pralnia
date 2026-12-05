import "server-only";
import { PHOTO_BUCKET } from "@/lib/account";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export type PhotoProblem = "missing" | "tooLarge" | "format";

export class PhotoError extends Error {
  constructor(readonly problem: PhotoProblem) {
    super(`Photo rejected: ${problem}`);
  }
}

/**
 * Validates a photo from a form and uploads it as the logged-in user into
 * "<userId>/<random>.jpg" (the storage policy only allows the own folder).
 * Returns the storage path. The upload time is taken by the database.
 */
export async function uploadPhoto(userId: string, value: FormDataEntryValue | null): Promise<string> {
  if (!(value instanceof File) || value.size === 0) throw new PhotoError("missing");
  if (value.size > MAX_PHOTO_BYTES) throw new PhotoError("tooLarge");

  const bytes = new Uint8Array(await value.arrayBuffer());
  // JPEG magic number; the phone always sends a re-encoded JPEG.
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new PhotoError("format");
  }

  const path = `${userId}/${crypto.randomUUID()}.jpg`;
  const supabase = await createClient();
  const { error } = await supabase.storage
    .from(PHOTO_BUCKET)
    .upload(path, bytes, { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error(`Photo upload failed: ${error.message}`);
  return path;
}

/** Best-effort cleanup when the database step after an upload fails. */
export async function discardPhoto(path: string) {
  await createAdminClient().storage.from(PHOTO_BUCKET).remove([path]);
}
