/** A link's token: 16-64 characters of base64url (the database checks the same shape). */
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

/** Characters nobody sees that come along when text is copied from an app. */
const INVISIBLE = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

/**
 * The token from /dolacz/<token> anywhere in the text. Also from a link inside
 * another one, where "/" is written as %2F (l.facebook.com/l.php?u=...,
 * /jezyk?next=...), and with a capital "Dolacz" from a phone's keyboard.
 */
export function inviteTokenInLink(text: string): string | null {
  let plain = text.replace(INVISIBLE, "");
  // A link in a link in a link at most; ASCII only, so a stray "%" is harmless.
  for (let i = 0; i < 3; i++) {
    plain = plain.replace(/%([2-7][0-9a-f])/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  }
  const token = /\/dolacz\/+\s*([A-Za-z0-9_-]+)/i.exec(plain)?.[1];
  return token && TOKEN.test(token) ? token : null;
}

/**
 * The token from whatever was pasted: the link from the group with anything
 * around it, or the token alone. Null when there is none.
 */
export function inviteTokenFrom(pasted: string): string | null {
  const alone = pasted.replace(INVISIBLE, "").trim();
  return inviteTokenInLink(pasted) ?? (TOKEN.test(alone) ? alone : null);
}
