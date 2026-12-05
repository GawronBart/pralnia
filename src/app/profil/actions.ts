"use server";

import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { deleteAccount } from "@/lib/account";
import { createClient } from "@/lib/supabase/server";
import { LOCALES } from "@/i18n/config";
import { dictionaryFor, getDictionary } from "@/i18n/server";

export type DeleteState = { error?: string };

/** The confirmation word in any language (the page may have been opened in another one). */
const CONFIRM_WORDS = new Set(LOCALES.map((locale) => dictionaryFor(locale).deleteAccount.confirmWord));

export async function deleteAccountAction(_prev: DeleteState, formData: FormData): Promise<DeleteState> {
  // Only ever the logged-in user's own account.
  const [profile, t] = await Promise.all([getCurrentProfile(), getDictionary()]);
  if (!CONFIRM_WORDS.has(String(formData.get("confirm") ?? "").trim().toUpperCase())) {
    return { error: t.deleteAccountMessages.typeToConfirm(t.deleteAccount.confirmWord) };
  }

  try {
    await deleteAccount(profile.id);
  } catch (err) {
    console.error("Account deletion failed", err);
    return { error: t.deleteAccountMessages.failed };
  }

  // The user no longer exists; this only clears the session cookies.
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/witaj?powod=konto-usuniete");
}
