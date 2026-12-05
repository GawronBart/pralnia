import { describe, expect, it } from "vitest";
import { AuthError } from "@supabase/supabase-js";
import { authErrorMessage } from "@/lib/auth-errors";
import { pl } from "@/i18n/dictionaries/pl";
import { en } from "@/i18n/dictionaries/en";

describe("admin login errors", () => {
  it("say in the chosen language that only admins log in", () => {
    const hook = new AuthError("Logowanie jest tylko dla opiekunów suszarni.", 403, "hook_error");
    expect(authErrorMessage(hook, en.login.messages)).toBe(en.login.messages.adminsOnly);
    expect(authErrorMessage(hook, pl.login.messages)).toBe(pl.login.messages.adminsOnly);
  });

  it("know the code errors and fall back to a general message", () => {
    expect(authErrorMessage(new AuthError("x", 400, "otp_expired"), en.login.messages)).toBe(en.login.messages.codeInvalid);
    expect(authErrorMessage(new AuthError("x", 429, "over_email_send_rate_limit"), pl.login.messages)).toBe(
      pl.login.messages.tooManyAttempts,
    );
    expect(authErrorMessage(new AuthError("x", 500, "unexpected_failure"), pl.login.messages)).toBe(
      pl.login.messages.somethingWrong,
    );
  });
});
