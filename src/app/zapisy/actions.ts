"use server";

import { revalidatePath } from "next/cache";
import { requireRoom } from "@/lib/auth";
import { bookingErrorText, callBookings } from "@/lib/bookings-api";
import { bookingWhen } from "@/lib/booking-format";
import { getDictionary, getLocale } from "@/i18n/server";

export type BookingState = { ok?: string; error?: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function bookAction(_prev: BookingState, formData: FormData): Promise<BookingState> {
  const [, t, locale] = await Promise.all([requireRoom(), getDictionary(), getLocale()]);
  const date = String(formData.get("date") ?? "");
  const machine = Number(formData.get("machine"));
  const firstHour = Number(formData.get("firstHour"));
  const hours = Number(formData.get("hours"));
  if (!DATE.test(date) || ![machine, firstHour, hours].every(Number.isInteger)) {
    return { error: t.bookings.failed };
  }

  const result = await callBookings({ action: "book", date, machine, firstHour, hours });
  revalidatePath("/zapisy");
  revalidatePath("/");
  if (result?.ok) {
    const when = bookingWhen(t.bookings.when, { slot_date: date, first_hour: firstHour, hours, machine }, locale);
    return { ok: t.bookings.booked.replace("{when}", when) };
  }
  return { error: bookingErrorText(result, t, t.bookings.failed) };
}

export async function cancelBookingAction(_prev: BookingState, formData: FormData): Promise<BookingState> {
  const [, t] = await Promise.all([requireRoom(), getDictionary()]);
  const bookingId = String(formData.get("booking_id") ?? "");
  if (!UUID.test(bookingId)) return { error: t.bookings.cancelFailed };

  const result = await callBookings({ action: "cancel", bookingId });
  revalidatePath("/zapisy");
  revalidatePath("/");
  if (result?.ok) return { ok: t.bookings.cancelled };
  return { error: bookingErrorText(result, t, t.bookings.cancelFailed) };
}
