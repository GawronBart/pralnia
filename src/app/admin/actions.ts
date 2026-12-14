"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { hoursInputToMinutes, parseHoursList } from "@/lib/format";
import { parseInviteForm } from "@/lib/invites";
import { isValidRoomCode, normalizeRoom, parseRoomList } from "@shared/rooms";
import { spreadsheetId } from "@shared/sheet";
import { bookingErrorText, callBookings } from "@/lib/bookings-api";
import { dictionaryFor } from "@/i18n/server";

export type FormResult = { ok?: string; error?: string };

// ---------------------------------------------------------------------------
// Schedule sheet
// ---------------------------------------------------------------------------

/** Runs the sync-sheet Edge Function now, even if the sheet looks unchanged. */
export async function syncSheetNowAction(): Promise<FormResult> {
  await requireAdmin();
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { error: "Nie udało się uruchomić synchronizacji." };
  // The function checks that the token is an admin's.
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/sync-sheet`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ force: true }),
    cache: "no-store",
  }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as
    | { status?: string; slots?: number; issues?: number }
    | null;
  revalidatePath("/admin/grafik");
  if (!res || !body) return { error: "Nie udało się uruchomić synchronizacji." };
  if (body.status === "skipped") return { error: "Synchronizacja była przed chwilą. Spróbuj za 30 s." };
  if (body.status === "error" || !res.ok) {
    // The function answers generically; the reason is in the run log (admins only).
    const { data: last } = await supabase
      .from("sheet_sync_runs")
      .select("error")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return { error: last?.error ?? "Synchronizacja nie powiodła się." };
  }
  if (body.status === "unchanged") return { ok: "Arkusz bez zmian od ostatniej synchronizacji." };
  return { ok: `Zsynchronizowano: ${body.slots ?? 0} wpisów, do wyjaśnienia: ${body.issues ?? 0}.` };
}

export async function resolveSheetIssueAction(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireAdmin();
  const value = String(formData.get("value") ?? "");
  const intent = String(formData.get("intent") ?? "alias");
  const supabase = await createClient();

  if (intent === "ignore") {
    const { error } = await supabase.rpc("ignore_sheet_issue", { normalized_value: value });
    if (error) return { error: "Nie udało się zapisać decyzji." };
  } else {
    const room = normalizeRoom(String(formData.get("room") ?? ""));
    if (!isValidRoomCode(room)) return { error: "Podaj poprawny numer pokoju." };
    const { error } = await supabase.rpc("resolve_sheet_issue", { normalized_value: value, room_code: room });
    if (error) return { error: error.code === "22023" ? `Pokoju ${room} nie ma na liście.` : "Nie udało się zapisać decyzji." };
  }
  revalidatePath("/admin/grafik");
  return {};
}

/** Adds selected values from the sheet (already in room-code format) as rooms. */
export async function acceptSheetRoomsAction(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireAdmin();
  const codes = formData.getAll("code").map((v) => normalizeRoom(String(v))).filter(isValidRoomCode);
  if (codes.length === 0) return { error: "Zaznacz co najmniej jeden numer." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_sheet_rooms", { codes });
  if (error) return { error: "Nie udało się dodać pokoi." };
  revalidatePath("/admin/grafik");
  revalidatePath("/admin/pokoje");
  return { ok: `Dodano pokoi: ${data ?? 0}.` };
}

// ---------------------------------------------------------------------------
// Phones and accounts (admin room changes are not limited and are logged as such)
// ---------------------------------------------------------------------------

/** "17", "nr 17" or "urządzenie nr 17": a phone's number; anything with "@": an account's email. */
export async function adminSetRoomAction(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireAdmin();
  const who = String(formData.get("account") ?? "").trim().toLowerCase();
  const deviceNo = /^(urządzenie\s*)?(nr\s*)?(\d+)$/.exec(who)?.[3];
  const code = normalizeRoom(String(formData.get("room") ?? ""));
  if (!deviceNo && !who.includes("@")) return { error: "Podaj numer urządzenia albo adres e-mail konta." };
  if (!isValidRoomCode(code)) return { error: "Podaj poprawny numer pokoju." };

  const supabase = await createClient();
  const update = supabase.from("profiles").update({ room_code: code });
  const { data, error } = await (deviceNo ? update.eq("device_no", Number(deviceNo)) : update.eq("email", who)).select(
    "id",
  );
  if (error) {
    return {
      error:
        error.code === "23514" || error.code === "23503"
          ? `Pokoju ${code} nie ma na liście aktywnych pokoi.`
          : "Nie udało się zmienić pokoju.",
    };
  }
  if (!data?.length) return { error: "Nie ma takiego urządzenia ani konta." };

  revalidatePath("/admin/urzadzenia");
  return { ok: `${deviceNo ? `Urządzenie nr ${deviceNo}` : who}: pokój ${code}.` };
}

/** Blocks a phone (or an account): no access from its next request, no more push. */
export async function blockDeviceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.rpc("block_device", { device: String(formData.get("id") ?? "") });
  if (error) console.error("Blocking failed", error.message);
  revalidatePath("/admin/urzadzenia");
}

export async function unblockDeviceAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.rpc("unblock_device", { device: String(formData.get("id") ?? "") });
  if (error) console.error("Unblocking failed", error.message);
  revalidatePath("/admin/urzadzenia");
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

/** Adds pasted rooms; rooms already on the list but inactive are re-activated. */
export async function importRoomsAction(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireAdmin();
  const { valid, invalid } = parseRoomList(String(formData.get("rooms") ?? ""));
  if (valid.length === 0) {
    return { error: invalid.length ? "Żaden wpis nie jest poprawnym numerem pokoju." : "Wklej listę pokoi." };
  }

  const supabase = await createClient();
  const { data: existing, error: readError } = await supabase
    .from("rooms")
    .select("code, active")
    .in("code", valid);
  if (readError) return { error: "Nie udało się odczytać listy pokoi." };

  const known = new Map((existing ?? []).map((r) => [r.code, r.active]));
  const toInsert = valid.filter((c) => !known.has(c));
  const toActivate = valid.filter((c) => known.get(c) === false);

  if (toInsert.length > 0) {
    const { error } = await supabase.from("rooms").insert(toInsert.map((code) => ({ code })));
    if (error) return { error: "Nie udało się dodać pokoi." };
  }
  if (toActivate.length > 0) {
    const { error } = await supabase.from("rooms").update({ active: true }).in("code", toActivate);
    if (error) return { error: "Nie udało się włączyć nieaktywnych pokoi." };
  }

  revalidatePath("/admin/pokoje");
  const parts = [`Dodano: ${toInsert.length}`];
  if (toActivate.length) parts.push(`włączono ponownie: ${toActivate.length}`);
  const unchanged = valid.length - toInsert.length - toActivate.length;
  if (unchanged) parts.push(`bez zmian: ${unchanged}`);
  if (invalid.length) parts.push(`pominięte niepoprawne: ${invalid.length}`);
  return { ok: `${parts.join(", ")}.` };
}

export async function setRoomActiveAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const code = normalizeRoom(String(formData.get("code") ?? ""));
  const active = formData.get("active") === "true";
  if (!isValidRoomCode(code)) return;

  const supabase = await createClient();
  const { error } = await supabase.from("rooms").update({ active }).eq("code", code);
  if (error) throw new Error("Nie udało się zmienić statusu pokoju.");
  revalidatePath("/admin/pokoje");
}

/** People living in a room (1 or 2): the room's weekly limit is the limit per person times this. */
export async function setRoomSeatsAction(code: string, seats: number): Promise<FormResult> {
  await requireAdmin();
  if (!isValidRoomCode(code) || (seats !== 1 && seats !== 2)) return { error: "Nieprawidłowa liczba osób." };

  const supabase = await createClient();
  const { data, error } = await supabase.from("rooms").update({ seats }).eq("code", code).select("code");
  if (error || data.length === 0) return { error: "Nie udało się zapisać liczby osób." };
  revalidatePath("/admin/pokoje");
  return { ok: "Zapisano" };
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/** An optional https link: null when empty, undefined when it is not one. */
function httpsLink(value: string): string | null | undefined {
  const link = value.trim();
  if (!link) return null;
  if (link.length > 500 || /\s/.test(link)) return undefined;
  try {
    return new URL(link).protocol === "https:" ? link : undefined;
  } catch {
    return undefined;
  }
}

/** Links of "Zapłać i uruchom pralkę" with their labels in the error message. */
const WASH_LINKS = [
  ["wash_url", "Strona pralek"],
  ["wash_help_url", "Instrukcja (PL)"],
  ["wash_help_url_en", "Instrukcja (EN)"],
  ["wash_url_machine_1", "Link pralki 1"],
  ["wash_url_machine_2", "Link pralki 2"],
  ["wash_url_machine_3", "Link pralki 3"],
  ["wash_url_machine_4", "Link pralki 4"],
] as const;

/** Device numbers of the machines ("Kod urządzenia"); empty = none, otherwise digits only. */
const WASH_DEVICE_CODES = [1, 2, 3, 4].map((n) => [`wash_device_code_${n}` as const, n] as const);

export async function saveSettingsAction(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const admin = await requireAdmin();
  const get = (name: string) => String(formData.get(name) ?? "");

  // Empty limit field = limit switched off.
  const optionalInt = (name: string) => (get(name).trim() === "" ? null : Number(get(name)));
  const weeklyWashes = optionalInt("weekly_washes_per_person");
  const sheetUrl = get("sheet_url").trim();
  const reminderTime = get("collect_reminder_time");
  const dayBoundary = get("day_boundary_time");
  const intervals = parseHoursList(get("repeat_interval_hours"));
  const escalationReminder = Number(get("admin_escalation_reminder"));
  const quietStart = get("quiet_hours_start");
  const quietEnd = get("quiet_hours_end");
  const photoDays = Number(get("photo_retention_days"));
  const sessionDays = Number(get("session_retention_days"));
  const bookingsMode = get("bookings_mode");
  const cancelDeadline = get("booking_cancel_deadline_hours").trim() === "" ? null : hoursInputToMinutes(get("booking_cancel_deadline_hours"));
  const bookingReminder = optionalInt("booking_reminder_minutes");
  const afterWash = optionalInt("after_wash_minutes");
  const hangGrace = get("hang_grace_hours").trim() === "" ? null : hoursInputToMinutes(get("hang_grace_hours"));
  const afterWashRepeat = Number(get("after_wash_repeat_minutes"));
  const afterWashMax = Number(get("after_wash_max"));
  const washLinks = Object.fromEntries(WASH_LINKS.map(([name]) => [name, httpsLink(get(name))])) as Record<
    (typeof WASH_LINKS)[number][0],
    string | null | undefined
  >;

  const deviceCodes = Object.fromEntries(
    WASH_DEVICE_CODES.map(([name]) => {
      const code = get(name).trim();
      return [name, code === "" ? null : /^\d{1,12}$/.test(code) ? code : undefined];
    }),
  ) as Record<(typeof WASH_DEVICE_CODES)[number][0], string | null | undefined>;

  const errors: string[] = [];
  if (weeklyWashes !== null && (!Number.isInteger(weeklyWashes) || weeklyWashes < 1 || weeklyWashes > 50))
    errors.push("Limit prań na osobę tygodniowo: liczba całkowita od 1 do 50 (puste = bez limitu).");
  if (sheetUrl && !spreadsheetId(sheetUrl))
    errors.push("Link do arkusza: wklej adres https://docs.google.com/spreadsheets/d/....");
  if (!/^\d{2}:\d{2}$/.test(reminderTime)) errors.push("Przypomnienie o godzinie: podaj godzinę w formacie GG:MM.");
  if (!/^\d{2}:\d{2}$/.test(dayBoundary) || dayBoundary > "12:00")
    errors.push("Doba zaczyna się o: godzina od 00:00 do 12:00.");
  if (intervals === null)
    errors.push("Kolejne przypomnienia: od 1 do 10 odstępów w pełnych albo połówkach godzin, od 0,5 do 72 h, np. 12; 3; 1,5.");
  if (!Number.isInteger(escalationReminder) || escalationReminder < 1 || escalationReminder > 20)
    errors.push("Wiadomość do adminów: przypomnienie nr od 1 do 20.");
  if (!/^\d{2}:\d{2}$/.test(quietStart) || !/^\d{2}:\d{2}$/.test(quietEnd))
    errors.push("Cisza nocna: podaj godziny w formacie GG:MM.");
  if (!Number.isInteger(photoDays) || photoDays < 1 || photoDays > 7)
    errors.push("Przechowywanie zdjęć: od 1 do 7 dni.");
  if (!Number.isInteger(sessionDays) || sessionDays < 7 || sessionDays > 365)
    errors.push("Przechowywanie historii: od 7 do 365 dni.");
  if (!["off", "admins", "on"].includes(bookingsMode)) errors.push("Zapisy: wybierz tryb z listy.");
  if (get("booking_cancel_deadline_hours").trim() !== "" && (cancelDeadline === null || cancelDeadline > 10080))
    errors.push("Wypis: od 0,02 do 168 h przed praniem (puste = do startu).");
  if (bookingReminder !== null && (!Number.isInteger(bookingReminder) || bookingReminder < 1 || bookingReminder > 1440))
    errors.push("Przypomnienie przed praniem: od 1 do 1440 min (puste = bez przypomnienia).");
  if (afterWash !== null && (!Number.isInteger(afterWash) || afterWash < 0 || afterWash > 180))
    errors.push("Pierwsze „Pranie już wywieszone?”: od 0 do 180 min (puste = bez powiadomień).");
  if (!Number.isInteger(afterWashRepeat) || afterWashRepeat < 1 || afterWashRepeat > 120)
    errors.push("Ponawiaj co: od 1 do 120 min.");
  if (!Number.isInteger(afterWashMax) || afterWashMax < 1 || afterWashMax > 10)
    errors.push("Najwyżej powiadomień: od 1 do 10.");
  if (get("hang_grace_hours").trim() !== "" && (hangGrace === null || hangGrace > 720))
    errors.push("Czas od końca terminu: od 0,02 do 12 h (puste = zawsze od kliknięcia).");
  for (const [name, label] of WASH_LINKS) {
    if (washLinks[name] === undefined) errors.push(`${label}: wklej adres zaczynający się od https://.`);
  }
  for (const [name, n] of WASH_DEVICE_CODES) {
    if (deviceCodes[name] === undefined) errors.push(`Kod urządzenia pralki ${n}: same cyfry, do 12 (puste = bez kodu).`);
  }
  if (errors.length) return { error: errors.join(" ") };

  const supabase = await createClient();
  const { error } = await supabase
    .from("settings")
    .update({
      weekly_washes_per_person: weeklyWashes,
      sheet_url: sheetUrl || null,
      collect_reminder_time: reminderTime,
      day_boundary_time: dayBoundary,
      repeat_interval_minutes: intervals!,
      admin_escalation_reminder: escalationReminder,
      quiet_hours_start: quietStart,
      quiet_hours_end: quietEnd,
      photo_retention_days: photoDays,
      session_retention_days: sessionDays,
      bookings_mode: bookingsMode,
      booking_cancel_deadline_minutes: cancelDeadline,
      booking_reminder_minutes: bookingReminder,
      after_wash_minutes: afterWash,
      hang_grace_minutes: hangGrace,
      after_wash_repeat_minutes: afterWashRepeat,
      after_wash_max: afterWashMax,
      wash_url: washLinks.wash_url!,
      wash_help_url: washLinks.wash_help_url!,
      wash_help_url_en: washLinks.wash_help_url_en!,
      wash_url_machine_1: washLinks.wash_url_machine_1!,
      wash_url_machine_2: washLinks.wash_url_machine_2!,
      wash_url_machine_3: washLinks.wash_url_machine_3!,
      wash_url_machine_4: washLinks.wash_url_machine_4!,
      wash_device_code_1: deviceCodes.wash_device_code_1!,
      wash_device_code_2: deviceCodes.wash_device_code_2!,
      wash_device_code_3: deviceCodes.wash_device_code_3!,
      wash_device_code_4: deviceCodes.wash_device_code_4!,
      updated_by: admin.id,
    })
    .eq("id", true);
  if (error) return { error: "Nie udało się zapisać ustawień." };

  revalidatePath("/admin/ustawienia");
  return { ok: "Zapisano ustawienia." };
}

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

/** Removes a booking of any room through the bookings function (clears its cells, tells the room). */
export async function adminDeleteBookingAction(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireAdmin();
  const bookingId = String(formData.get("booking_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return { error: "Nieznany zapis." };

  const result = await callBookings({ action: "cancel", bookingId });
  revalidatePath("/admin/zapisy");
  revalidatePath("/admin");
  if (result?.ok) return { ok: "Usunięto zapis." };
  return { error: bookingErrorText(result, dictionaryFor("pl"), "Nie udało się usunąć zapisu.") };
}

// ---------------------------------------------------------------------------
// Links for the dormitory's group
// ---------------------------------------------------------------------------

/** A new link: valid for the given days or with no end date, optionally for a number of phones. */
export async function createInviteAction(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireAdmin();
  const request = parseInviteForm(formData);
  if ("error" in request) return request;
  const { days, maxUses } = request;
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_invite", {
    ...(days === null ? { no_expiry: true } : { days }),
    max_uses: maxUses ?? undefined,
  });
  revalidatePath("/admin/zaproszenia");
  if (error) return { error: error.message };
  return { ok: "Link utworzony. Skopiuj go z listy niżej." };
}

/** Turns a link off: nobody new joins with it; accounts made with it stay. */
export async function disableInviteAction(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.rpc("disable_invite", { invite_id: id });
  if (error) console.error("Disabling the invite failed", error.message);
  revalidatePath("/admin/zaproszenia");
}
