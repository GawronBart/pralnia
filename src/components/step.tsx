// One step of a wash on the home page: the one needed now has a strong frame and
// a filled number, the others are quiet.

/** The thicker frame is a shadow, so nothing moves when the step changes. */
export function stepFrame(current: boolean): string {
  return `rounded-[14px] border bg-surface ${
    current ? "border-accent shadow-[0_0_0_1px_var(--accent)]" : "border-border"
  }`;
}

export function StepHead({ no, title, lead, current }: { no: number; title: string; lead: string; current: boolean }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span
        className={`grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums ${
          current ? "bg-accent text-(--accent-contrast)" : "border border-border-strong text-muted"
        }`}
        data-testid="step-no"
      >
        {no}
      </span>
      <div className="min-w-0">
        <h2 className="panel-title leading-7">{title}</h2>
        <p className="muted text-sm">{lead}</p>
      </div>
    </div>
  );
}
