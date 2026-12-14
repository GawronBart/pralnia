"use client";

import { startTransition, useActionState } from "react";
import { hoursListInput, minutesToHoursInput } from "@/lib/format";
import { saveSettingsAction, type FormResult } from "../actions";

export type SettingsValues = {
  weeklyWashesPerPerson: number | null;
  sheetUrl: string | null;
  collectReminderTime: string;
  dayBoundaryTime: string;
  repeatIntervalMinutes: number[];
  adminEscalationReminder: number;
  quietHoursStart: string;
  quietHoursEnd: string;
  photoRetentionDays: number;
  sessionRetentionDays: number;
  bookingsMode: "off" | "admins" | "on";
  bookingCancelDeadlineMinutes: number | null;
  bookingReminderMinutes: number | null;
  afterWashMinutes: number | null;
  hangGraceMinutes: number | null;
  afterWashRepeatMinutes: number;
  afterWashMax: number;
  washUrl: string | null;
  washHelpUrl: string | null;
  washHelpUrlEn: string | null;
  /** Machines 1-4. */
  washMachineUrls: (string | null)[];
  washDeviceCodes: (string | null)[];
};

export function SettingsForm({ initial }: { initial: SettingsValues }) {
  const [state, formAction, pending] = useActionState<FormResult, FormData>(saveSettingsAction, {});

  return (
    <form
      action={formAction}
      // Sent by hand: a form action would clear the fields, and after an error the admin
      // keeps what was typed (`action` stays for a page without JavaScript).
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="space-y-5"
    >
      <Group title="Grafik">
        <Field
          name="sheet_url"
          label="Link do arkusza Google z grafikiem"
          hint="Arkusz udostępniony kontu usługi aplikacji jako Edytujący."
          defaultValue={initial.sheetUrl ?? ""}
          type="url"
          required={false}
        />
        <Field
          name="weekly_washes_per_person"
          label="Limit prań na osobę tygodniowo"
          hint="Limit pokoju = ten limit razy liczba osób w pokoju (zakładka Pokoje). Jedno pranie = jedna pralka na godzinę. Pon.-nd., zapisy z aplikacji i wpisy pokoju w arkuszu. Puste = bez limitu."
          defaultValue={initial.weeklyWashesPerPerson === null ? "" : String(initial.weeklyWashesPerPerson)}
          inputMode="numeric"
          required={false}
        />
      </Group>

      <Group title="Zapisy na pranie">
        <label className="field">
          <span>Zapisy w aplikacji</span>
          <select name="bookings_mode" defaultValue={initial.bookingsMode} className="input">
            <option value="off">Wyłączone</option>
            <option value="admins">Tylko admini (test)</option>
            <option value="on">Włączone dla wszystkich</option>
          </select>
          <span className="muted text-xs font-normal">Zapis trafia do arkusza z grafikiem.</span>
        </label>
        <Field
          name="booking_cancel_deadline_hours"
          label="Wypis możliwy najpóźniej (h przed praniem)"
          hint="Puste = do startu prania."
          defaultValue={
            initial.bookingCancelDeadlineMinutes === null ? "" : minutesToHoursInput(initial.bookingCancelDeadlineMinutes)
          }
          required={false}
        />
        <Field
          name="booking_reminder_minutes"
          label="Przypomnienie przed praniem (min)"
          hint="Do osób z pokoju, które widzą termin (kolejne godziny i pralki razem). Puste = bez przypomnienia."
          defaultValue={initial.bookingReminderMinutes === null ? "" : String(initial.bookingReminderMinutes)}
          inputMode="numeric"
          required={false}
        />
        <Field
          name="wash_url"
          label="Strona pralek (karta „Zapłać i uruchom pralkę”)"
          hint="Strona pralek akademika, otwierana w nowej karcie. Puste = bez karty."
          defaultValue={initial.washUrl ?? ""}
          type="url"
          required={false}
        />
        <Field
          name="wash_help_url"
          label="Instrukcja (PL)"
          hint="Link „Pełna instrukcja” w karcie. Puste = bez linku."
          defaultValue={initial.washHelpUrl ?? ""}
          type="url"
          required={false}
        />
        <Field
          name="wash_help_url_en"
          label="Instrukcja (EN)"
          hint="Dla wersji angielskiej. Puste = instrukcja polska."
          defaultValue={initial.washHelpUrlEn ?? ""}
          type="url"
          required={false}
        />
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">Pralki (opcjonalnie)</legend>
          <p className="muted text-xs">
            Link zastępuje stronę pralek, gdy termin pokoju na tej pralce trwa albo zaczyna się w ciągu 15 min
            (zwykle pusty: bez konta PG trzeba wejść przez stronę pralek). Kod urządzenia: same cyfry, pokazywane
            pod pralkami na rysunku w karcie „Zapłać i uruchom pralkę”.
          </p>
          <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
            <Field
              name="wash_url_machine_1"
              label="Link pralki 1"
              defaultValue={initial.washMachineUrls[0] ?? ""}
              type="url"
              required={false}
            />
            <Field
              name="wash_device_code_1"
              label="Kod urządzenia pralki 1"
              defaultValue={initial.washDeviceCodes[0] ?? ""}
              inputMode="numeric"
              required={false}
            />
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
            <Field
              name="wash_url_machine_2"
              label="Link pralki 2"
              defaultValue={initial.washMachineUrls[1] ?? ""}
              type="url"
              required={false}
            />
            <Field
              name="wash_device_code_2"
              label="Kod urządzenia pralki 2"
              defaultValue={initial.washDeviceCodes[1] ?? ""}
              inputMode="numeric"
              required={false}
            />
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
            <Field
              name="wash_url_machine_3"
              label="Link pralki 3"
              defaultValue={initial.washMachineUrls[2] ?? ""}
              type="url"
              required={false}
            />
            <Field
              name="wash_device_code_3"
              label="Kod urządzenia pralki 3"
              defaultValue={initial.washDeviceCodes[2] ?? ""}
              inputMode="numeric"
              required={false}
            />
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
            <Field
              name="wash_url_machine_4"
              label="Link pralki 4"
              defaultValue={initial.washMachineUrls[3] ?? ""}
              type="url"
              required={false}
            />
            <Field
              name="wash_device_code_4"
              label="Kod urządzenia pralki 4"
              defaultValue={initial.washDeviceCodes[3] ?? ""}
              inputMode="numeric"
              required={false}
            />
          </div>
        </fieldset>
      </Group>

      <Group title="Po praniu">
        <Field
          name="after_wash_minutes"
          label="Pierwsze „Pranie już wywieszone?” (min po końcu terminu)"
          hint="Push do telefonów pokoju. 0 = od razu. Puste = bez powiadomień."
          defaultValue={initial.afterWashMinutes === null ? "" : String(initial.afterWashMinutes)}
          inputMode="numeric"
          required={false}
        />
        <Field
          name="after_wash_repeat_minutes"
          label="Ponawiaj co (min)"
          defaultValue={String(initial.afterWashRepeatMinutes)}
          inputMode="numeric"
        />
        <Field
          name="after_wash_max"
          label="Najwyżej powiadomień"
          hint="Łącznie z pierwszym; do kliknięcia „Wywieszam pranie”."
          defaultValue={String(initial.afterWashMax)}
          inputMode="numeric"
        />
        <Field
          name="hang_grace_hours"
          label="Czas na suszarce od końca terminu (do h po końcu)"
          hint="Pranie wywieszone w tym czasie po końcu terminu liczy się od końca terminu, później od kliknięcia. Puste = zawsze od kliknięcia."
          defaultValue={initial.hangGraceMinutes === null ? "" : minutesToHoursInput(initial.hangGraceMinutes)}
          required={false}
        />
      </Group>

      <Group title="Przypomnienia o zabraniu prania">
        <Field
          name="collect_reminder_time"
          label="Przypomnienie o godzinie"
          hint="Pierwsze przypomnienie następnego dnia po wywieszeniu. Push do telefonów pokoju."
          type="time"
          defaultValue={initial.collectReminderTime}
        />
        <Field
          name="day_boundary_time"
          label="Doba zaczyna się o"
          hint="Pranie wywieszone wcześniej liczy się do poprzedniego dnia (od 00:00 do 12:00)."
          type="time"
          defaultValue={initial.dayBoundaryTime}
        />
        <Field
          name="repeat_interval_hours"
          label="Kolejne przypomnienia po (h)"
          hint="Odstępy po kolei, np. 12; 3; 1,5. Ostatni się powtarza, póki pranie wisi."
          defaultValue={hoursListInput(initial.repeatIntervalMinutes)}
          inputMode="text"
        />
        <Field
          name="admin_escalation_reminder"
          label="Wiadomość do adminów przy przypomnieniu nr"
          hint="Razem z tym przypomnieniem (od 1 do 20)."
          defaultValue={String(initial.adminEscalationReminder)}
          inputMode="numeric"
        />
        <p className="muted text-xs">
          Cisza nocna: przypomnienia o zabraniu, zgłoszenia „pranie dalej wisi” i zmiany zapisów czekają do jej
          końca. Następny odstęp liczy się od końca ciszy.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field
            name="quiet_hours_start"
            label="Cisza nocna od"
            type="time"
            defaultValue={initial.quietHoursStart}
          />
          <Field
            name="quiet_hours_end"
            label="Cisza nocna do"
            type="time"
            defaultValue={initial.quietHoursEnd}
          />
        </div>
      </Group>

      <Group title="Przechowywanie danych">
        <Field
          name="photo_retention_days"
          label="Zdjęcia kasowane po (dni)"
          defaultValue={String(initial.photoRetentionDays)}
          inputMode="numeric"
        />
        <Field
          name="session_retention_days"
          label="Historia kasowana po (dni)"
          defaultValue={String(initial.sessionRetentionDays)}
          inputMode="numeric"
        />
      </Group>

      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice" role="status">{state.ok}</p>}
      <button className="btn-primary" disabled={pending}>
        {pending ? "Zapisuję..." : "Zapisz ustawienia"}
      </button>
    </form>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="section-label mb-2">{title}</legend>
      {children}
    </fieldset>
  );
}

function Field({
  name,
  label,
  hint,
  defaultValue,
  type = "text",
  inputMode = "decimal",
  required = true,
}: {
  name: string;
  label: string;
  hint?: string;
  defaultValue: string;
  type?: "text" | "time" | "url";
  inputMode?: "decimal" | "numeric" | "text";
  required?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        name={name}
        type={type}
        defaultValue={defaultValue}
        inputMode={type === "text" ? inputMode : undefined}
        required={required}
        className="input"
      />
      {hint && <span className="muted text-xs font-normal">{hint}</span>}
    </label>
  );
}
