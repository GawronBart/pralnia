"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isLocale, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, safeNextPath } from "@/i18n/config";
import { createClient } from "@/lib/supabase/server";

/**
 * Remembers the chosen language on this device and goes back to `next`. When
 * logged in, it also becomes the language of push notifications and emails.
 */
export async function setLocaleAction(formData: FormData): Promise<void> {
  const locale = formData.get("locale");
  const next = safeNextPath(formData.get("next"));
  if (isLocale(locale)) {
    (await cookies()).set(LOCALE_COOKIE, locale, {
      maxAge: LOCALE_COOKIE_MAX_AGE,
      path: "/",
      sameSite: "lax",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
    });
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    if (data?.claims) {
      const { error } = await supabase.rpc("set_locale", { locale });
      if (error) console.error("Saving the language failed", error.message);
    }
  }
  redirect(next);
}
