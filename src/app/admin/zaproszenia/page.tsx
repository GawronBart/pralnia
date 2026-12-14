import type { Metadata } from "next";
import { Suspense } from "react";
import { CopyLink } from "@/components/copy-link";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { selectAll } from "@/lib/select-all";
import { appOrigin } from "@/lib/app-origin";
import { getRequestTime } from "@/lib/request-time";
import { formatDateTime } from "@/lib/format";
import { inviteState, inviteValidity } from "@/lib/invites";
import { disableInviteAction } from "../actions";
import { CreateInviteForm } from "./invite-forms";

export const metadata: Metadata = { title: "Zaproszenia" };

export default function AdminInvitesPage() {
  return (
    <Suspense fallback={<p className="muted">Ładowanie...</p>}>
      <Invites />
    </Suspense>
  );
}

type Invite = {
  id: string;
  token: string;
  created_at: string;
  expires_at: string | null;
  disabled_at: string | null;
  uses: number;
  max_uses: number | null;
  creator: { email: string | null } | null;
};

async function Invites() {
  await requireAdmin();
  const supabase = await createClient();
  const [invites, origin, now] = await Promise.all([
    selectAll((from, to) =>
      supabase
        .from("invites")
        .select(
          "id, token, created_at, expires_at, disabled_at, uses, max_uses, creator:profiles!invites_created_by_fkey(email)",
        )
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    appOrigin(),
    getRequestTime(),
  ]);
  if (invites.error) return <p className="error">Nie udało się wczytać zaproszeń.</p>;
  const list = (invites.data ?? []) as Invite[];
  // Working links first; disabled, expired and used up ones folded away.
  const active = list.filter((invite) => inviteState(invite, now).active);
  const old = list.filter((invite) => !inviteState(invite, now).active);

  return (
    <div className="space-y-4">
      <section className="card space-y-3">
        <h2 className="panel-title">Nowy link do grupy akademika</h2>
        <p className="muted text-sm">
          Mieszkańcy nie logują się: otwierają link, wybierają pokój i ten telefon korzysta z aplikacji dla tego
          pokoju. Bez ważnego linku nowy telefon nie dołączy. Telefony, które już dołączyły, działają dalej po
          wyłączeniu linku.
        </p>
        <CreateInviteForm />
      </section>

      <section className="card space-y-3">
        <h2 className="panel-title">
          Aktywne linki <span className="muted font-normal">({active.length})</span>
        </h2>
        {active.length === 0 ? (
          <p className="muted text-sm">Żaden link teraz nie działa.</p>
        ) : (
          <InviteList invites={active} origin={origin} now={now} />
        )}
        {old.length > 0 && (
          <details className="border-t border-border pt-3" data-testid="old-invites">
            <summary className="link inline-flex min-h-11 cursor-pointer items-center text-sm">
              Pokaż starsze ({old.length})
            </summary>
            <InviteList invites={old} origin={origin} now={now} />
          </details>
        )}
      </section>
    </div>
  );
}

function InviteList({ invites, origin, now }: { invites: Invite[]; origin: string; now: number }) {
  return (
    <ul className="divide-y divide-border">
      {invites.map((invite) => {
        const url = `${origin}/dolacz/${invite.token}`;
        const { label, active } = inviteState(invite, now);
        return (
          <li key={invite.id} className="space-y-2 py-3 text-sm" data-testid="invite">
            <div className="flex items-start justify-between gap-3">
              <code className="min-w-0 break-all text-xs" data-testid="invite-url">
                {url}
              </code>
              <span className={`badge shrink-0 ${active ? "" : "opacity-70"}`} data-testid="invite-state">
                {label}
              </span>
            </div>
            <p className="muted text-xs" data-testid="invite-validity">
              Utworzony {formatDateTime(invite.created_at)}
              {invite.creator && <>, {invite.creator.email}</>}. {inviteValidity(invite.expires_at)}.
            </p>
            <p className="text-xs" data-testid="invite-uses">
              Telefony z tego linku: {invite.uses}
              {invite.max_uses !== null && <> z {invite.max_uses}</>}
            </p>
            {active && (
              <div className="flex gap-2">
                <CopyLink url={url} label="Kopiuj" copiedLabel="Skopiowano" />
                <form action={disableInviteAction}>
                  <input type="hidden" name="id" value={invite.id} />
                  <button className="btn-small">Wyłącz</button>
                </form>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
