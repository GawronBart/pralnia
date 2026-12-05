// Builds the HTTP request for the email fallback. Pure TypeScript (no Deno or
// npm imports) so it is unit-tested in tests/unit/mail.test.ts.
//   mailpit -> local Mailpit API (every mail stays on this computer)
//   brevo   -> Brevo transactional API (BREVO_API_KEY), EU provider
//   resend  -> Resend API (RESEND_API_KEY)
import type { Message } from "./reminders.ts";

export type MailProvider = "mailpit" | "brevo" | "resend";

export type MailConfig = {
  provider: MailProvider;
  /** "Name <email>" or a bare address; with Brevo it must be a verified sender. */
  from: string;
  appUrl: string;
  apiKey?: string;
  mailpitUrl?: string;
};

export type HttpRequest = { url: string; headers: Record<string, string>; body: string };

export function parseAddress(value: string): { name?: string; email: string } {
  const match = value.match(/^(.*)<([^>]+)>\s*$/);
  return match
    ? { name: match[1].trim() || undefined, email: match[2].trim() }
    : { email: value.trim() };
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

const OPEN_APP = { pl: "Otwórz aplikację", en: "Open the app" };

export function buildEmailRequest(config: MailConfig, to: string, message: Message): HttpRequest {
  const link = new URL(message.url, config.appUrl).toString();
  const open = OPEN_APP[message.locale];
  const text = `${message.body}\n\n${open}: ${link}\n\nPralnia DS3`;
  const html =
    `<p>${escapeHtml(message.body)}</p>` +
    `<p><a href="${escapeHtml(link)}">${open}</a></p><p style="color:#666">Pralnia DS3</p>`;
  const sender = parseAddress(config.from);

  switch (config.provider) {
    case "brevo":
      return {
        url: "https://api.brevo.com/v3/smtp/email",
        headers: {
          "api-key": config.apiKey ?? "",
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          sender: { name: sender.name ?? "Pralnia DS3", email: sender.email },
          to: [{ email: to }],
          subject: message.title,
          textContent: text,
          htmlContent: html,
        }),
      };
    case "resend":
      return {
        url: "https://api.resend.com/emails",
        headers: { Authorization: `Bearer ${config.apiKey ?? ""}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: config.from, to: [to], subject: message.title, text, html }),
      };
    case "mailpit":
      return {
        url: `${config.mailpitUrl ?? "http://supabase_inbucket_pralnia:8025"}/api/v1/send`,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          From: { Name: sender.name, Email: sender.email },
          To: [{ Email: to }],
          Subject: message.title,
          Text: text,
          HTML: html,
        }),
      };
  }
}
