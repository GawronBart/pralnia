import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { selectAll } from "@/lib/select-all";
import { getRequestTime } from "@/lib/request-time";
import { formatShortDateTime } from "@/lib/format";
import { getDictionary, getLocale } from "@/i18n/server";
import { fill } from "@/i18n/fill";
import { reminderWhen } from "@/lib/booking-format";
import { ReportStillHangingForm } from "@/components/drying-forms";
import { Elapsed } from "@/components/elapsed";
import { ArrowLeft } from "@/components/icons";
import { Loading } from "@/components/loading";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).rack.title };
}

export default function RackPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Rack />
    </Suspense>
  );
}

async function Rack() {
  const [, t, locale] = await Promise.all([getCurrentProfile(), getDictionary(), getLocale()]);
  const supabase = await createClient();
  // In the function's own order, page by page.
  const { data, error } = await selectAll((from, to) => supabase.rpc("rack_overview").range(from, to));
  const serverNow = getRequestTime();

  const active = (data ?? []).filter((s) => !s.collected_at);
  const collected = (data ?? []).filter((s) => s.collected_at);
  // The evening reminder of the own room's laundry (the database shows only those).
  const { data: reminders } = active.length
    ? await supabase.rpc("collect_reminders", { session_ids: active.map((s) => s.id) })
    : { data: [] };
  const reminderAt = new Map((reminders ?? []).map((r) => [r.session_id, r.next_at]));

  return (
    <div className="space-y-8">
      <h1 className="page-title">{t.rack.title}</h1>
      {error ? (
        <p className="error">{t.rack.loadError}</p>
      ) : (
        <>
          {/* Read like a departures board: room on the left, time on the right. */}
          <section className="space-y-2.5">
            <h2 className="section-label">
              {t.rack.nowHanging} <span className="tabular-nums">({active.length})</span>
            </h2>
            {active.length === 0 && <p className="muted text-sm">{t.rack.empty}</p>}
            {active.length > 0 && (
              <ul className="divide-y divide-border rounded-[14px] border border-border bg-surface px-4">
                {active.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                    <span className="min-w-0">
                      <span className="block text-[1.0625rem] font-semibold tabular-nums">{s.room_code}</span>
                      {reminderAt.get(s.id) && (
                        <span className="muted block text-xs tabular-nums" data-testid="reminder-at">
                          {fill(t.home.reminderAt, {
                            when: reminderWhen(reminderAt.get(s.id)!, serverNow, locale, t.home.today),
                          })}
                        </span>
                      )}
                    </span>
                    <span className="muted text-sm tabular-nums">
                      <Elapsed startedAt={s.started_at} serverNow={serverNow} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-2.5">
            <h2 className="section-label">{t.rack.collectedHeading}</h2>
            {collected.length === 0 && <p className="muted text-sm">{t.rack.noEntries}</p>}
            {collected.length > 0 && (
              <ul className="divide-y divide-border rounded-[14px] border border-border bg-surface px-4">
                {collected.map((s) => (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3"
                    data-testid="collected-session"
                    data-session-id={s.id}
                  >
                    <span className="space-x-2">
                      <span className="text-[1.0625rem] font-semibold tabular-nums">{s.room_code}</span>
                      <span className="muted text-sm tabular-nums">
                        {t.rack.collectedAt(formatShortDateTime(s.collected_at!))}
                      </span>
                    </span>
                    {s.reported_by_me ? (
                      <span className="badge">{t.rack.reported}</span>
                    ) : (
                      <ReportStillHangingForm sessionId={s.id} t={t.dryingForms} photoT={t.photo} />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      <Link href="/" className="link inline-flex items-center gap-1 text-sm">
        <ArrowLeft />
        {t.common.back}
      </Link>
    </div>
  );
}
