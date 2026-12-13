import { formatDateTime } from "./format";

// Links for the dormitory's group (/admin/zaproszenia). The database checks the
// same limits in create_invite.
export const MAX_INVITE_DAYS = 730;
export const MAX_INVITE_USES = 1000;

/** What the admin asks for: `days` null means no end date, `maxUses` null no limit. */
export type InviteRequest = { days: number | null; maxUses: number | null };

/** Reads the "new link" form; the error is for the admin, in Polish. */
export function parseInviteForm(formData: FormData): InviteRequest | { error: string } {
  const field = (name: string) => String(formData.get(name) ?? "").trim();
  const days = formData.has("no_expiry") ? null : Number(field("days"));
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > MAX_INVITE_DAYS)) {
    return { error: `Link może być ważny od 1 do ${MAX_INVITE_DAYS} dni. Bez terminu: zaznacz „Nie wygasa”.` };
  }
  const maxUses = field("max_uses") === "" ? null : Number(field("max_uses"));
  if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > MAX_INVITE_USES)) {
    return { error: `Limit użyć: od 1 do ${MAX_INVITE_USES} albo puste pole (bez limitu).` };
  }
  return { days, maxUses };
}

type InviteLimits = {
  /** Null: no end date. */
  expires_at: string | null;
  disabled_at: string | null;
  uses: number;
  max_uses: number | null;
};

/** The same rule as working_invite in the database, with a name for the list. */
export function inviteState(invite: InviteLimits, now: number): { label: string; active: boolean } {
  if (invite.disabled_at) return { label: "wyłączony", active: false };
  if (invite.expires_at !== null && Date.parse(invite.expires_at) <= now) return { label: "wygasł", active: false };
  if (invite.max_uses !== null && invite.uses >= invite.max_uses) return { label: "wykorzystany", active: false };
  return { label: "działa", active: true };
}

/** "Ważny do 20.12.2026, 14:00" or "Ważny bez terminu". */
export function inviteValidity(expiresAt: string | null): string {
  return expiresAt === null ? "Ważny bez terminu" : `Ważny do ${formatDateTime(expiresAt)}`;
}
