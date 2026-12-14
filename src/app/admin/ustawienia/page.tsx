import type { Metadata } from "next";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Ustawienia" };

export default function AdminSettingsPage() {
  return (
    <Suspense fallback={<p className="muted">Ładowanie...</p>}>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase.from("settings").select("*").single();
  if (error || !data) return <p className="error">Nie udało się wczytać ustawień.</p>;

  return (
    <section className="card space-y-4">
      <div>
        <h2 className="panel-title">Zasady</h2>
      </div>
      <SettingsForm
        initial={{
          weeklyWashesPerPerson: data.weekly_washes_per_person,
          sheetUrl: data.sheet_url,
          collectReminderTime: data.collect_reminder_time.slice(0, 5),
          dayBoundaryTime: data.day_boundary_time.slice(0, 5),
          repeatIntervalMinutes: data.repeat_interval_minutes,
          adminEscalationReminder: data.admin_escalation_reminder,
          quietHoursStart: data.quiet_hours_start.slice(0, 5),
          quietHoursEnd: data.quiet_hours_end.slice(0, 5),
          photoRetentionDays: data.photo_retention_days,
          sessionRetentionDays: data.session_retention_days,
          bookingsMode: data.bookings_mode as "off" | "admins" | "on",
          bookingCancelDeadlineMinutes: data.booking_cancel_deadline_minutes,
          bookingReminderMinutes: data.booking_reminder_minutes,
          afterWashMinutes: data.after_wash_minutes,
          hangGraceMinutes: data.hang_grace_minutes,
          afterWashRepeatMinutes: data.after_wash_repeat_minutes,
          afterWashMax: data.after_wash_max,
          washUrl: data.wash_url,
          washHelpUrl: data.wash_help_url,
          washHelpUrlEn: data.wash_help_url_en,
          washMachineUrls: [data.wash_url_machine_1, data.wash_url_machine_2, data.wash_url_machine_3, data.wash_url_machine_4],
          washDeviceCodes: [data.wash_device_code_1, data.wash_device_code_2, data.wash_device_code_3, data.wash_device_code_4],
        }}
      />
    </section>
  );
}
