"use client";

import { useActionState, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { fill } from "@/i18n/fill";
import { Availability, groupOf, MAX_HOURS, type Column, type Filter, type Taken } from "@/lib/booking-availability";
import { bookingDay, bookingHours, bookingWhen, shortDate, slotEndMs, slotStartMs, weekStart } from "@/lib/booking-format";
import type { WashLinks, WashTerm } from "@/lib/wash-link";
import { bookAction, type BookingState } from "./actions";
import { groupColor, groupName, LaundryPlan } from "./laundry-plan";
import { NotificationsCard } from "@/components/notifications-card";
import { WashLink } from "@/components/wash-link";
import { SlotReminders } from "@/components/slot-reminders";
import type { ReminderBlock } from "@/lib/slot-reminders";

export type PickerMachine = Column;
export type PickerDay = { date: string; machines: PickerMachine[] };
export type Quota = { used: number; limit: number | null };

type Props = {
  days: PickerDay[];
  taken: Taken[];
  quotas: Record<string, Quota>;
  /** Warsaw date and hour of the request: hours that have started today are not offered. */
  now: { date: string; hour: number };
  room: string;
  locale: Locale;
  t: Dictionary["bookings"];
  /** For the prompt to turn on notifications after a booking. */
  notificationsT: Dictionary["notifications"];
  /** "Nastawiam pranie" after a booking. */
  washLinks: WashLinks;
  washT: Dictionary["wash"];
  /** The room's coming blocks (refreshed after a booking): alarm and calendar for the new one. */
  reminderBlocks: ReminderBlock[];
  remindersT: Dictionary["slotReminders"];
};

type T = Dictionary["bookings"];
type Pick = { hour: number; machine: number };

const ANY: Filter = { kind: "any" };
const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Machines (plan, filters) → day → a cell of the hours x machines table → sheet from the bottom (length, "Zapisz"). */
export function BookingPicker({
  days,
  taken,
  quotas,
  now,
  room,
  locale,
  t,
  notificationsT,
  washLinks,
  washT,
  reminderBlocks,
  remindersT,
}: Props) {
  const availability = useMemo(() => new Availability(taken, now), [taken, now]);
  const [filter, setFilter] = useState<Filter>(ANY);
  const firstFree = (f: Filter) => days.find((d) => availability.freeHours(d, f) > 0)?.date ?? null;
  const [date, setDate] = useState<string | null>(() => firstFree(ANY));
  const [pick, setPick] = useState<Pick | null>(null);
  const [hours, setHours] = useState(1);
  // The confirmation sheet (a modal <dialog>): the cell that opened it gets focus back.
  const sheet = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const booked = useRef(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  // The slot just booked, for "Nastawiam pranie" under the confirmation.
  const [bookedTerm, setBookedTerm] = useState<{ term: WashTerm; at: number } | null>(null);
  const [state, formAction, pending] = useActionState(async (prev: BookingState, formData: FormData) => {
    const result = await bookAction(prev, formData);
    setSheetError(result.error ?? null);
    if (result.ok) {
      booked.current = true;
      sheet.current?.close();
      const slot = {
        slot_date: String(formData.get("date")),
        first_hour: Number(formData.get("firstHour")),
        hours: Number(formData.get("hours")),
      };
      setBookedTerm({
        term: { start: slotStartMs(slot), end: slotEndMs(slot), machine: Number(formData.get("machine")) },
        at: Date.now(),
      });
    }
    return result;
  }, {});

  const day = days.find((d) => d.date === date) ?? null;
  // The block the new booking belongs to (the page data refreshes after booking).
  const bookedBlock = bookedTerm
    ? (reminderBlocks.find((b) => b.startsAt <= bookedTerm.term.start && bookedTerm.term.start < b.endsAt) ?? null)
    : null;
  const weeks = [...new Set(days.map((d) => weekStart(d.date)))];
  const quotaWeek = date ? weekStart(date) : (weeks[0] ?? null);
  const quota = quotaWeek ? quotas[quotaWeek] : undefined;
  const left = !quota || quota.limit === null ? MAX_HOURS : Math.max(quota.limit - quota.used, 0);
  const chosen = day && pick ? (day.machines.find((m) => m.machine === pick.machine) ?? null) : null;
  const maxHours = day && pick && chosen ? availability.maxHours(day.date, chosen, pick.hour, left) : 0;
  const length = Math.max(1, Math.min(hours, maxHours));
  // Open the sheet for a picked cell and keep that cell visible above it.
  useEffect(() => {
    const dialog = sheet.current;
    if (!pick || !dialog || dialog.open) return;
    dialog.showModal();
    const cell = opener.current?.getBoundingClientRect();
    if (cell) window.scrollBy({ top: cell.top - (window.innerHeight - dialog.offsetHeight) / 3 });
  }, [pick]);

  useEffect(() => {
    if (state.ok) status.current?.focus();
  }, [state]);

  /** Esc, "Anuluj", a tap outside or a booking done: nothing stays picked. */
  function onSheetClose() {
    setPick(null);
    setHours(1);
    setSheetError(null);
    if (booked.current) booked.current = false;
    else opener.current?.focus();
  }

  const groups = [...new Set(days.flatMap((d) => d.machines.map((m) => groupOf(m.tab))).filter((g): g is string => !!g))];

  function choose(next: Filter) {
    setFilter(next);
    setPick(null);
    setHours(1);
    // Keep the day when it still has free hours for the new choice.
    if (!day || availability.freeHours(day, next) === 0) setDate(firstFree(next));
  }

  const isOn = (f: Filter) =>
    f.kind === filter.kind &&
    (f.kind !== "group" || (filter.kind === "group" && filter.group === f.group)) &&
    (f.kind !== "machine" || (filter.kind === "machine" && filter.machine === f.machine));

  return (
    <div className="space-y-5">
      {/* 1. Which machines */}
      <section className="space-y-3">
        <LaundryPlan filter={filter} onChange={choose} t={t} />
        <div className="grid grid-cols-3 items-stretch gap-2">
          {[...groups.map((group): Filter => ({ kind: "group", group })), ANY].map((f) => {
            const label = f.kind === "group" ? groupName(f.group, t) : t.anyMachine;
            return (
              <button
                key={label}
                type="button"
                aria-label={label}
                aria-pressed={isOn(f)}
                data-testid={`filter-${f.kind === "group" ? f.group : "any"}`}
                className={`flex min-h-14 flex-col items-center justify-center rounded-[10px] border-2 px-1 text-sm leading-tight ${
                  isOn(f) ? "" : "border-border bg-surface"
                }`}
                style={isOn(f) ? selectedFilterStyle(f) : undefined}
                onClick={() => choose(f)}
              >
                <span className="flex items-center gap-1.5 font-semibold">
                  {isOn(f) ? <span aria-hidden>✓</span> : f.kind === "group" ? <Swatch group={f.group} /> : null}
                  {f.kind === "group" ? f.group : label}
                </span>
                {f.kind === "group" && (
                  <span className="text-[0.7rem] whitespace-nowrap opacity-85">{f.group === "P1" ? t.sideWindow : t.sideDoor}</span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Day */}
      <fieldset className="space-y-2">
        <legend className="section-label">{t.dayLegend}</legend>
        {quota && quota.limit !== null && quotaWeek && (
          <p className="text-sm tabular-nums" data-testid="quotas">
            {fill(t.quota, { week: shortDate(quotaWeek), left: String(left), limit: String(quota.limit) })}
          </p>
        )}
        <div className="space-y-1.5">
          {weeks.map((w) => (
            <div key={w} className="grid grid-cols-7 gap-1">
              {Array.from({ length: 7 }, (_, i) => {
                const d = days.find((x) => x.date === addDays(w, i));
                if (!d) return <span key={i} />;
                const free = availability.freeHours(d, filter);
                const today = d.date === now.date;
                const [weekday, dm] = bookingDay(d.date, locale).split(" ");
                return (
                  <button
                    key={d.date}
                    type="button"
                    aria-pressed={d.date === date}
                    aria-label={`${bookingDay(d.date, locale)}${today ? `, ${t.today}` : ""}, ${fill(t.hoursCount, { count: String(free) })}`}
                    disabled={free === 0}
                    data-testid={`day-${d.date}`}
                    onClick={() => {
                      setDate(d.date);
                      setPick(null);
                      setHours(1);
                    }}
                    className={`flex min-h-14 flex-col items-center justify-center rounded-[10px] border px-0.5 text-xs leading-tight tabular-nums disabled:opacity-35 ${
                      d.date === date
                        ? "border-accent bg-accent font-semibold text-(--accent-contrast)"
                        : today
                          ? "border-2 border-border-strong bg-surface font-semibold"
                          : "border-border bg-surface"
                    }`}
                  >
                    <span>{today ? t.today : weekday}</span>
                    <span>{dm}</span>
                    <span className={`text-[0.7rem] ${d.date === date ? "" : "text-muted"}`}>
                      {fill(t.hoursCount, { count: String(free) })}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </fieldset>

      {/* 3. Hours x machines */}
      {state.ok && (
        <>
          <p ref={status} tabIndex={-1} className="notice outline-none" role="status">
            {state.ok}
          </p>
          {bookedTerm && <WashLink terms={[bookedTerm.term]} links={washLinks} now={bookedTerm.at} t={washT} />}
          {bookedBlock && <SlotReminders block={bookedBlock} t={remindersT} />}
          <NotificationsCard t={notificationsT} compact dismissible lead={notificationsT.leadBooked} />
        </>
      )}
      {day && (
        <section className="space-y-2">
          <h2 className="section-label">{fill(t.dayTable, { day: bookingDay(day.date, locale) })}</h2>
          <HourTable
            grid={availability.grid(day, filter)}
            pick={pick}
            length={length}
            t={t}
            onPick={(hour, machine, cell) => {
              // The picked cell again: unpick it.
              if (pick?.hour === hour && pick.machine === machine) {
                sheet.current?.close();
                return;
              }
              opener.current = cell;
              setSheetError(null);
              setPick({ hour, machine });
              setHours(1);
            }}
          />
        </section>
      )}

      {/* 4. Sheet from the bottom: summary, length, "Zapisz" / "Anuluj". The table above stays
          visible, so a longer booking lights up the next hours. */}
      <dialog
        ref={sheet}
        aria-labelledby="booking-sheet-title"
        onClose={onSheetClose}
        onClick={(e) => {
          if (e.target === e.currentTarget) sheet.current?.close(); // the dimmed page around it
        }}
        className="sheet fixed inset-x-0 top-auto bottom-0 mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-3xl overflow-y-auto rounded-t-[14px] border border-b-0 border-border bg-surface p-0 text-foreground shadow-[0_-8px_24px_rgba(0,0,0,0.18)] backdrop:bg-black/35"
        data-testid="booking-sheet"
      >
        {day && pick && chosen && (
          <form
            action={formAction}
            className="space-y-4 px-4 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <input type="hidden" name="date" value={day.date} />
            <input type="hidden" name="machine" value={chosen.machine} />
            <input type="hidden" name="firstHour" value={pick.hour} />
            <input type="hidden" name="hours" value={length} />
            <div className="space-y-1">
              <h2 id="booking-sheet-title" className="panel-title">
                {t.sheetTitle}
              </h2>
              <p className="text-[0.9375rem] tabular-nums" data-testid="booking-summary">
                {fill(t.summary, {
                  room,
                  when: bookingWhen(t.when, { slot_date: day.date, first_hour: pick.hour, hours: length, machine: chosen.machine }, locale),
                })}
              </p>
            </div>
            {maxHours === 0 ? (
              <p className="error">{t.limitReached}</p>
            ) : (
              <div role="group" aria-label={t.hoursLegend} className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label={t.fewerHours}
                  disabled={length <= 1}
                  data-testid="hours-minus"
                  onClick={() => setHours(length - 1)}
                  className="h-11 w-11 rounded-[10px] border border-border-strong text-xl leading-none disabled:opacity-35"
                >
                  −
                </button>
                <output
                  aria-live="polite"
                  data-testid="hours-value"
                  className="min-w-12 text-center text-base font-semibold tabular-nums"
                >
                  {fill(t.hoursCount, { count: String(length) })}
                </output>
                <button
                  type="button"
                  aria-label={t.moreHours}
                  disabled={length >= maxHours}
                  data-testid="hours-plus"
                  onClick={() => setHours(length + 1)}
                  className="h-11 w-11 rounded-[10px] border border-border-strong text-xl leading-none disabled:opacity-35"
                >
                  +
                </button>
              </div>
            )}
            {sheetError && (
              <p className="error" role="alert">
                {sheetError}
              </p>
            )}
            <div className="flex gap-2">
              <button type="button" className="btn-secondary" onClick={() => sheet.current?.close()}>
                {t.sheetCancel}
              </button>
              <button className="btn-primary flex-1" disabled={pending || maxHours === 0}>
                {pending ? t.booking : t.book}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}

function HourTable({
  grid,
  pick,
  length,
  t,
  onPick,
}: {
  grid: ReturnType<Availability["grid"]>;
  pick: Pick | null;
  length: number;
  t: T;
  onPick: (hour: number, machine: number, cell: HTMLButtonElement) => void;
}) {
  if (grid.rows.length === 0) return <p className="muted text-sm">{t.noFreeHours}</p>;
  const inPick = (hour: number, machine: number) =>
    !!pick && pick.machine === machine && hour >= pick.hour && hour < pick.hour + length;

  return (
    <table className="w-full table-fixed border-separate border-spacing-1 text-sm" data-testid="hour-table">
      <thead>
        <tr>
          <th scope="col" className="w-14">
            <span className="sr-only">{t.dayLegend}</span>
          </th>
          {grid.machines.map((m) => (
            <th key={m.machine} scope="col" className="pb-1 font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <Swatch group={groupOf(m.tab)} />
                {m.machine}
                <span className="muted text-[0.7rem] font-normal">{groupOf(m.tab)}</span>
              </span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {grid.rows.map((row) => (
          <tr key={row.hour} data-testid={`row-${row.hour}`}>
            <th scope="row" className="text-left text-xs font-medium tabular-nums">
              {hh(row.hour)}
            </th>
            {row.cells.map(({ column, state, label }) => {
              const selected = inPick(row.hour, column.machine);
              // Someone else's hour shows the room from the sheet ("212A"), like the sheet itself.
              const byRoom = state === "taken" && label ? label : null;
              const word = state === "free" ? t.freeSlot : state === "mine" ? t.yourRoom : t.takenSlot;
              if (state === "closed") return <td key={column.machine} aria-hidden />;
              return (
                <td key={column.machine} className="p-0">
                  <button
                    type="button"
                    disabled={state !== "free"}
                    aria-pressed={state === "free" ? selected : undefined}
                    aria-label={fill(t.cellAria, {
                      machine: String(column.machine),
                      hours: bookingHours(row.hour, 1),
                      state: byRoom ? fill(t.takenBy, { room: byRoom }) : word,
                    })}
                    data-testid={`cell-${row.hour}-${column.machine}`}
                    data-state={state}
                    onClick={(e) => onPick(row.hour, column.machine, e.currentTarget)}
                    className={`flex min-h-11 w-full items-center justify-center rounded-[8px] border px-0.5 text-[0.7rem] leading-tight ${
                      selected
                        ? "border-accent bg-accent font-semibold text-(--accent-contrast)"
                        : state === "free"
                          ? "border-border bg-surface hover:border-accent"
                          : state === "mine"
                            ? "border-2 border-(--mine-border) bg-(--mine-bg) font-semibold text-(--mine-text)"
                            : "cell-taken border-transparent font-medium"
                    }`}
                  >
                    {selected ? (
                      "✓"
                    ) : state === "free" ? null : byRoom ? (
                      <span className="block max-w-full truncate text-[0.65rem] tabular-nums" data-testid="cell-room">
                        {byRoom}
                      </span>
                    ) : (
                      word
                    )}
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A chosen filter: a frame in the group's colour on its light shade ("Obojętnie" in the main colour). */
function selectedFilterStyle(f: Filter): CSSProperties {
  if (f.kind !== "group") return { borderColor: "var(--accent)", background: "var(--notice-bg)" };
  const soft = f.group === "P1" ? "var(--p1-soft)" : f.group === "P2" ? "var(--p2-soft)" : "var(--notice-bg)";
  return { borderColor: groupColor(f.group), background: soft, color: groupColor(f.group) };
}

/** The group's colour (the number and group name say the same in text). */
function Swatch({ group }: { group: string | null }) {
  return <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: groupColor(group) }} />;
}
