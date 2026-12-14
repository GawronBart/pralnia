// The drawing of the laundry room, part of Client Components (the booking picker,
// "Zapłać i uruchom pralkę"), not an entry of its own.
import type { Dictionary } from "@/i18n/dictionaries/pl";
import { fill } from "@/i18n/fill";
import type { Filter } from "@/lib/booking-availability";

type T = Dictionary["bookings"];

/** The laundry room as seen from inside: window on the left, P1 (1, 2), P2 (3, 4), door on the right. */
const GROUPS = [
  { group: "P1", machines: [1, 2], color: "var(--p1)" },
  { group: "P2", machines: [3, 4], color: "var(--p2)" },
] as const;

export function groupColor(group: string | null): string {
  return GROUPS.find((g) => g.group === group)?.color ?? "var(--muted)";
}

export function groupName(group: string, t: T): string {
  return group === "P1" ? t.groupP1 : group === "P2" ? t.groupP2 : group;
}

function sideName(group: string, t: T): string {
  return group === "P1" ? t.sideWindow : t.sideDoor;
}

const COLUMNS = "grid grid-cols-[1.75rem_minmax(0,1fr)_minmax(0,1fr)_1.75rem] gap-2";

/**
 * The plan from public/pralki.png, drawn in the app's colours (both themes), to
 * choose from: groups and machines are buttons; the choice shows as a thicker
 * frame and ✓, not by colour alone.
 */
export function LaundryPlan({ filter, onChange, t }: { filter: Filter; onChange: (f: Filter) => void; t: T }) {
  const groupOn = (group: string) => filter.kind === "group" && filter.group === group;
  const machineOn = (machine: number) => filter.kind === "machine" && filter.machine === machine;

  return (
    <figure className="space-y-3" aria-label={t.planLabel}>
      <div className={`${COLUMNS} items-end`}>
        <WindowIcon />
        {GROUPS.map(({ group, machines, color }) => (
          <div key={group} className="space-y-1.5">
            <button
              type="button"
              aria-pressed={groupOn(group)}
              aria-label={groupName(group, t)}
              data-testid={`plan-group-${group}`}
              onClick={() => onChange({ kind: "group", group })}
              className={`${GROUP_HEAD} rounded-lg ${groupOn(group) ? "outline outline-2 outline-offset-2" : ""}`}
              style={{ color, outlineColor: color }}
            >
              <GroupFace group={group} on={groupOn(group)} />
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              {machines.map((machine) => (
                <button
                  key={machine}
                  type="button"
                  aria-pressed={machineOn(machine)}
                  aria-label={fill(t.machineAria, { machine: String(machine), group, side: sideName(group, t) })}
                  data-testid={`plan-machine-${machine}`}
                  onClick={() => onChange({ kind: "machine", machine })}
                  {...tile(machineOn(machine), color)}
                >
                  <MachineFace machine={machine} on={machineOn(machine)} />
                </button>
              ))}
            </div>
          </div>
        ))}
        <DoorIcon />
      </div>
      <figcaption className="sr-only">{t.planLabel}</figcaption>
    </figure>
  );
}

/**
 * The same plan to read: the device number under each machine, `mine` marked as a
 * chosen machine above, with "Twój termin". Readers get the numbers row only.
 */
export function LaundryCodes({
  codes,
  mine,
  label,
  t,
}: {
  /** Device numbers of machines 1-4 (index 0 = machine 1). */
  codes: (string | null)[];
  mine: number[];
  label: string;
  t: Pick<Dictionary["wash"], "machine" | "code" | "mine">;
}) {
  return (
    <figure aria-label={label} className="space-y-1">
      <div className={`${COLUMNS} items-end`} aria-hidden>
        <WindowIcon />
        {GROUPS.map(({ group, machines, color }) => (
          <div key={group} className="space-y-1.5">
            <div className={GROUP_HEAD} style={{ color }}>
              <GroupFace group={group} on={false} />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {machines.map((machine) => (
                <div key={machine} {...tile(mine.includes(machine), color)}>
                  <MachineFace machine={machine} on={mine.includes(machine)} />
                </div>
              ))}
            </div>
          </div>
        ))}
        <DoorIcon />
      </div>
      <div className={COLUMNS}>
        {GROUPS.map(({ group, machines, color }) => (
          <ul key={group} className="grid grid-cols-2 gap-1.5 first:col-start-2">
            {machines.map((machine) => (
              <li
                key={machine}
                className="min-w-0 text-center"
                style={mine.includes(machine) ? { color } : undefined}
                data-testid={`wash-machine-${machine}`}
                data-mine={mine.includes(machine)}
              >
                <span className="sr-only">{fill(t.machine, { machine: String(machine) })} </span>
                {codes[machine - 1] && (
                  <>
                    <span className="sr-only">{t.code} </span>
                    <span className="block text-base leading-tight font-bold break-all tabular-nums min-[360px]:text-xl">
                      {codes[machine - 1]}
                    </span>
                  </>
                )}
                {mine.includes(machine) && <span className="block text-xs leading-tight font-semibold"> {t.mine}</span>}
              </li>
            ))}
          </ul>
        ))}
      </div>
    </figure>
  );
}

const GROUP_HEAD = "flex min-h-11 w-full flex-col items-center justify-center";

function GroupFace({ group, on }: { group: string; on: boolean }) {
  return (
    <>
      <span className="text-lg font-bold leading-none">
        {on ? "✓ " : ""}
        {group}
      </span>
      <GroupArrow />
    </>
  );
}

/** A machine's tile; a chosen one has a thicker frame in the group's colour (drawn inside, so nothing moves). */
function tile(on: boolean, color: string) {
  return {
    className: "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg border border-border bg-surface py-1",
    style: on ? { borderColor: color, boxShadow: `inset 0 0 0 1px ${color}` } : undefined,
  };
}

function MachineFace({ machine, on }: { machine: number; on: boolean }) {
  return (
    <>
      <WasherIcon />
      <span className="text-sm font-semibold leading-none">
        {on ? "✓ " : ""}
        {machine}
      </span>
    </>
  );
}

function GroupArrow() {
  return (
    <svg viewBox="0 0 100 10" className="mt-1 h-2.5 w-full" aria-hidden preserveAspectRatio="none">
      <path d="M2 5 L8 1 L8 9 Z M98 5 L92 1 L92 9 Z" fill="currentColor" />
      <line x1="8" y1="5" x2="92" y2="5" stroke="currentColor" strokeWidth="2" strokeDasharray="2 3" />
    </svg>
  );
}

function WasherIcon() {
  return (
    <svg viewBox="0 0 40 48" className="h-9 w-8" aria-hidden>
      <rect x="1" y="1" width="38" height="46" rx="3" fill="var(--muted)" />
      <rect x="5" y="5" width="30" height="7" rx="1.5" fill="var(--surface)" />
      <circle cx="26" cy="8.5" r="1.4" fill="var(--muted)" />
      <circle cx="30.5" cy="8.5" r="1.4" fill="var(--muted)" />
      <rect x="8" y="7" width="8" height="3" rx="1" fill="var(--muted)" />
      <circle cx="20" cy="30" r="11" fill="none" stroke="var(--surface)" strokeWidth="3" />
      <path d="M12.5 30 q3.75 -4 7.5 0 t7.5 0" fill="none" stroke="var(--surface)" strokeWidth="2.5" />
    </svg>
  );
}

function WindowIcon() {
  return (
    <svg viewBox="0 0 28 48" className="h-12 w-7 text-border" aria-hidden>
      <rect x="1" y="2" width="26" height="4" fill="currentColor" />
      <rect x="4" y="6" width="20" height="36" fill="none" stroke="currentColor" strokeWidth="2" />
      <line x1="14" y1="6" x2="14" y2="42" stroke="currentColor" strokeWidth="2" />
      <rect x="2" y="42" width="24" height="4" fill="currentColor" />
    </svg>
  );
}

function DoorIcon() {
  return (
    <svg viewBox="0 0 28 48" className="h-12 w-7 text-border" aria-hidden>
      <path d="M3 46 V3 H25 V46" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <path d="M6 44 V8 L20 5 V46 Z" fill="currentColor" />
      <circle cx="17" cy="26" r="1.6" fill="var(--surface)" />
    </svg>
  );
}
