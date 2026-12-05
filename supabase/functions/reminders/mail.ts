// Email fallback: sends the request built by ../_shared/mail.ts.
// Provider and credentials come from the function's secrets (MAIL_PROVIDER,
// MAIL_FROM, BREVO_API_KEY / RESEND_API_KEY, MAILPIT_API_URL).
import { buildEmailRequest, type MailProvider } from "../_shared/mail.ts";
import type { Message } from "../_shared/reminders.ts";

const PROVIDERS: MailProvider[] = ["mailpit", "brevo", "resend"];

export async function sendEmail(to: string, message: Message, appUrl: string): Promise<void> {
  const provider = (Deno.env.get("MAIL_PROVIDER") ?? "mailpit") as MailProvider;
  if (!PROVIDERS.includes(provider)) throw new Error(`Unknown MAIL_PROVIDER: ${provider}`);

  const request = buildEmailRequest(
    {
      provider,
      from: Deno.env.get("MAIL_FROM") ?? "Pralnia DS3 <pralnia@localhost>",
      appUrl,
      apiKey: Deno.env.get(provider === "brevo" ? "BREVO_API_KEY" : "RESEND_API_KEY"),
      mailpitUrl: Deno.env.get("MAILPIT_API_URL"),
    },
    to,
    message,
  );
  const res = await fetch(request.url, {
    method: "POST",
    headers: request.headers,
    body: request.body,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`${provider} ${res.status}: ${(await res.text()).slice(0, 200)}`);
}
