import { execFileSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

/** Service-role client for test setup only (keys come from .env.local). */
export function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Run `npm run setup:env` first (missing .env.local).");
  return createClient<Database>(url, key, { auth: { persistSession: false } });
}

/** Runs SQL as postgres in the local database container (test setup only). */
export function psql(sql: string): string {
  return execFileSync("docker", ["exec", "supabase_db_pralnia", "psql", "-U", "postgres", "-At", "-c", sql], {
    encoding: "utf8",
  }).trim();
}

/** A real JPEG drawn in the page, so the app's resize step can decode it. */
export async function makeJpeg(page: Page, label: string) {
  const dataUrl = await page.evaluate((text) => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#4a7bd0";
    ctx.fillRect(0, 0, 640, 480);
    ctx.fillStyle = "#fff";
    ctx.font = "48px sans-serif";
    ctx.fillText(text, 40, 260);
    return canvas.toDataURL("image/jpeg", 0.8);
  }, label);
  return {
    name: `${label}.jpg`,
    mimeType: "image/jpeg",
    buffer: Buffer.from(dataUrl.split(",")[1], "base64"),
  };
}

/**
 * A room that did not exist before, so entries left by earlier runs never get
 * in the way (a random code alone sometimes hit a room already in use).
 */
export async function freshRoom(letter: "A" | "B" = "A"): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const code = `${10000 + Math.floor(Math.random() * 89999)}${letter}`;
    const { data, error } = await adminClient()
      .from("rooms")
      .upsert({ code, active: true }, { onConflict: "code", ignoreDuplicates: true })
      .select("code");
    if (error) throw error;
    if (data.length === 1) return code;
  }
  throw new Error("No unused room code found");
}

/** A new working link from the group, made straight in the database (as an admin would). */
export function newInvite(): string {
  return psql("insert into invites (created_by) values (null) returning token").split("\n")[0];
}

/**
 * A phone joining `room` with the group link: /dolacz/<token>, the room in the
 * window, the home page. Returns the phone's account id.
 */
export async function joinRoom(page: Page, room: string, token = newInvite()): Promise<string> {
  await page.goto(`/dolacz/${token}`);
  await page.getByLabel("Szukaj pokoju").fill(room);
  await page.getByRole("radio", { name: room, exact: true }).check({ force: true });
  await page.getByRole("button", { name: `Dołącz do pokoju ${room}` }).click();
  await page.waitForURL((url) => url.pathname === "/");
  return psql(
    `select id from profiles where room_code = '${room}' and invite_id is not null order by created_at desc limit 1`,
  );
}

/** Changes the room on /pokoj (search, select, save). */
export async function pickRoom(page: Page, room: string) {
  await page.goto("/pokoj");
  await page.getByLabel("Szukaj pokoju").fill(room);
  await page.getByRole("radio", { name: room, exact: true }).check({ force: true });
  await page.getByRole("button", { name: `Zapisz pokój ${room}` }).click();
}

/** A new phone in its own browser context that has just joined `room`. */
export async function residentIn(
  browser: Browser,
  room: string,
  permissions: string[] = [],
): Promise<{ page: Page; userId: string }> {
  const context = await browser.newContext({ ...test.info().project.use, permissions });
  const page = await context.newPage();
  const userId = await joinRoom(page, room);
  await expect(page).toHaveURL(/\/$/);
  return { page, userId };
}

/** A phone's short number, as the admin panel shows it. */
export function deviceNo(userId: string): string {
  return psql(`select device_no from profiles where id = '${userId}'`);
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Mailpit ${res.status} for ${url}`);
  return (await res.json()) as T;
}

/** Mailpit messages to `email` (newest first), optionally only with this subject. */
export async function mailsTo(email: string, subject?: string) {
  const { messages = [] } = await getJson<{ messages?: { ID: string; Subject: string; Snippet: string }[] }>(
    `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}&limit=50`,
  );
  return subject ? messages.filter((m) => m.Subject === subject) : messages;
}

/** Waits until Mailpit has at least one message to `email` with `subject`. */
export async function waitForMail(email: string, subject: string) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const found = await mailsTo(email, subject);
    if (found.length) return found;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No "${subject}" mail for ${email}`);
}

/** What pg_cron sends to the Edge Functions locally (seed.sql, npm run setup:cron). */
export const CRON_HEADERS = { "x-cron-secret": "local-cron-secret-for-dev-only" };

/** Runs the reminders Edge Function now (pg_cron also runs it every minute). */
export async function runReminders() {
  const res = await fetch("http://127.0.0.1:54321/functions/v1/reminders", { method: "POST", headers: CRON_HEADERS });
  if (!res.ok) throw new Error(`reminders ${res.status}: ${await res.text()}`);
  return res.json();
}

/** Waits for the newest login email to `email` in Mailpit and returns its code. */
export async function readOtpFromMailpit(email: string, sentAfter: Date): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const { messages = [] } = await getJson<{ messages?: { ID: string; Created: string }[] }>(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}&limit=5`,
    );
    const fresh = messages.find((m) => new Date(m.Created) >= sentAfter);
    if (fresh) {
      const msg = await getJson<{ Text: string }>(`${MAILPIT}/api/v1/message/${fresh.ID}`);
      const code = msg.Text.match(/\b(\d{6})\b/)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No login code for ${email} in Mailpit`);
}

/** "s123456@student.pg.edu.pl" -> "123456": what a person types on the login page. */
export function indexOf(email: string): string {
  return email.replace(/^s/, "").replace(/@.*$/, "");
}

/** Logs in with a code from Mailpit. */
export async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Numer indeksu").fill(indexOf(email));
  const sentAfter = new Date(Date.now() - 2000);
  await page.getByRole("button", { name: "Wyślij kod" }).click();
  await expect(page.getByLabel("Kod z maila")).toBeVisible();
  const code = await readOtpFromMailpit(email, sentAfter);
  await page.getByLabel("Kod z maila").fill(code);
  await page.getByRole("button", { name: "Zaloguj" }).click();
  await page.waitForURL((url) => url.pathname !== "/login");
}

/** Form error message (Next.js also renders an empty route announcer with role=alert). */
export function formError(page: Page) {
  return page.getByRole("alert").filter({ hasText: /\S/ });
}
