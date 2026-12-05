import type { AuthError } from "@supabase/supabase-js";
import type { Dictionary } from "@/i18n/dictionaries/pl";

type Messages = Dictionary["login"]["messages"];

/** An Auth error from the admin login in the chosen language. */
export function authErrorMessage(error: AuthError, m: Messages): string {
  switch (error.code) {
    case "otp_expired":
      return m.codeInvalid;
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return m.tooManyAttempts;
    case "email_address_invalid":
      return m.emailInvalid;
  }
  // The Auth hook refuses a new email account that is not an admin's (Polish message).
  if (error.status === 403 && error.message.includes("opiekunów")) return m.adminsOnly;
  return m.somethingWrong;
}
