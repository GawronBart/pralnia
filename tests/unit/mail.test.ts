import { describe, expect, it } from "vitest";
import { buildEmailRequest, escapeHtml, parseAddress } from "@shared/mail";
import { reminderMessage } from "@shared/reminders";

const message = reminderMessage("abc", "215A", 750);
const base = { from: "Pralnia DS3 <pralnia.ds3.test@gmail.com>", appUrl: "https://pralnia-ds3.vercel.app" };

describe("parseAddress / escapeHtml", () => {
  it("splits name and address", () => {
    expect(parseAddress("Pralnia DS3 <a@b.pl>")).toEqual({ name: "Pralnia DS3", email: "a@b.pl" });
    expect(parseAddress(" a@b.pl ")).toEqual({ email: "a@b.pl" });
  });

  it("escapes HTML", () => {
    expect(escapeHtml(`<b>"x" & 'y'</b>`)).toBe("&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;");
  });
});

describe("buildEmailRequest", () => {
  it("builds a Brevo transactional email with the verified sender", () => {
    const req = buildEmailRequest({ ...base, provider: "brevo", apiKey: "test-key" }, "s123456@student.pg.edu.pl", message);
    expect(req.url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(req.headers["api-key"]).toBe("test-key");
    const body = JSON.parse(req.body);
    expect(body.sender).toEqual({ name: "Pralnia DS3", email: "pralnia.ds3.test@gmail.com" });
    expect(body.to).toEqual([{ email: "s123456@student.pg.edu.pl" }]);
    expect(body.subject).toBe("Zabierz pranie z suszarki");
    expect(body.textContent).toContain("https://pralnia-ds3.vercel.app/");
    expect(body.htmlContent).toContain('<a href="https://pralnia-ds3.vercel.app/">');
  });

  it("builds Resend and Mailpit requests", () => {
    const resend = buildEmailRequest({ ...base, provider: "resend", apiKey: "re_x" }, "s1@student.pg.edu.pl", message);
    expect(resend.url).toBe("https://api.resend.com/emails");
    expect(resend.headers.Authorization).toBe("Bearer re_x");
    expect(JSON.parse(resend.body).from).toBe(base.from);

    const mailpit = buildEmailRequest({ ...base, provider: "mailpit", mailpitUrl: "http://mailpit:8025" }, "s1@student.pg.edu.pl", message);
    expect(mailpit.url).toBe("http://mailpit:8025/api/v1/send");
    expect(JSON.parse(mailpit.body).To).toEqual([{ Email: "s1@student.pg.edu.pl" }]);
  });

  it("writes the link label in the message's language", () => {
    const en = buildEmailRequest({ ...base, provider: "brevo" }, "s1@student.pg.edu.pl", reminderMessage("abc", "215A", 750, "en"));
    expect(JSON.parse(en.body).textContent).toContain("Open the app: https://pralnia-ds3.vercel.app/");
    const pl = buildEmailRequest({ ...base, provider: "brevo" }, "s1@student.pg.edu.pl", message);
    expect(JSON.parse(pl.body).htmlContent).toContain(">Otwórz aplikację</a>");
  });

  it("links admin notifications to the admin panel", () => {
    const req = buildEmailRequest(
      { ...base, provider: "brevo" },
      "s1@student.pg.edu.pl",
      { ...message, url: "/admin" },
    );
    expect(JSON.parse(req.body).textContent).toContain("https://pralnia-ds3.vercel.app/admin");
  });
});
