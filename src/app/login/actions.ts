"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDictionary, getLocale } from "@/i18n/server";
import { authErrorMessage } from "@/lib/auth-errors";
import { extractIndex, indexToEmail, isStudentEmail, normalizeEmail } from "@/lib/email";

export type LoginState = {
  step: "email" | "code";
  email: string;
  error?: string;
  info?: string;
};

/** Admins only: a code to their PG address. Residents join with the group link. */
export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const m = (await getDictionary()).login.messages;
  const intent = String(formData.get("intent") ?? "send");
  // The first step sends just the index number; the code step sends the address back.
  const index = formData.get("index");
  const email =
    index === null
      ? normalizeEmail(String(formData.get("email") ?? ""))
      : indexToEmail(extractIndex(String(index)));

  if (intent === "change-email") return { step: "email", email };
  if (!isStudentEmail(email)) return { step: "email", email, error: m.enterIndex };

  const supabase = await createClient();

  if (intent === "verify") {
    const token = String(formData.get("token") ?? "").replace(/\s+/g, "");
    if (!/^[0-9]{6}$/.test(token)) {
      return { step: "code", email, error: m.codeDigits };
    }
    const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
    if (error || !data.user) {
      return { step: "code", email, error: error ? authErrorMessage(error, m) : m.tryAgain };
    }
    const { data: profile } = await supabase
      .from("profiles")
      .select("room_code, locale")
      .eq("id", data.user.id)
      .single();
    // The language chosen on this device becomes the language of notifications.
    const locale = await getLocale();
    if (profile && profile.locale !== locale) {
      const { error: localeError } = await supabase.rpc("set_locale", { locale });
      if (localeError) console.error("Saving the language failed", localeError.message);
    }
    redirect(profile?.room_code ? "/" : "/pokoj");
  }

  // Don't email a code that the database would refuse anyway. This is only a
  // courtesy check: the Auth hook refuses new email accounts of non-admins.
  const { data: isAdmin, error: adminError } = await createAdminClient().rpc("is_admin_email", { email });
  if (adminError) return { step: "email", email, error: m.somethingWrong };
  if (!isAdmin) return { step: "email", email, error: m.adminsOnly };

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true },
  });
  if (error) return { step: "email", email, error: authErrorMessage(error, m) };

  return { step: "code", email, info: m.codeSent(email) };
}

export async function logoutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
