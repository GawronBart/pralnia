/** A link's token: 16-64 characters of base64url (the database checks the same shape). */
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * The token from whatever was pasted: the whole link from the group
 * (https://pralnia-ds3.vercel.app/dolacz/<token>, also with spaces or text
 * around it) or the token alone. Null when there is none.
 */
export function inviteTokenFrom(pasted: string): string | null {
  const text = pasted.trim();
  const inLink = /\/dolacz\/([A-Za-z0-9_-]+)/.exec(text)?.[1];
  const token = inLink ?? text;
  return TOKEN.test(token) ? token : null;
}
