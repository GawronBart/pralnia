"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { keepInviteLink } from "@/lib/ios";
import { createClient } from "@/lib/supabase/client";
import { RoomChoice, type RoomOption } from "@/components/room-choice";
import { fill } from "@/i18n/fill";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/pl";

/**
 * The room, then this phone's account: an anonymous Supabase sign-in made from
 * the phone, with the link's token and the room. The database creates the
 * account only while the link works (Auth hook and the new-account trigger).
 */
export function JoinRoomForm({
  token,
  locale,
  rooms,
  t,
  pickerT,
}: {
  token: string;
  locale: Locale;
  rooms: RoomOption[];
  t: Dictionary["join"];
  pickerT: Dictionary["roomPicker"];
}) {
  const router = useRouter();
  const [room, setRoom] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!room) return;
        setPending(true);
        setError(null);
        const supabase = createClient();
        const { error: signInError } = await supabase.auth.signInAnonymously({
          options: { data: { invite: token, room } },
        });
        if (signInError) {
          setPending(false);
          setError(signInError.status === 403 ? t.invalid : t.failed);
          return;
        }
        keepInviteLink(token);
        // The language chosen on this phone is the language of its notifications.
        if (locale !== "pl") await supabase.rpc("set_locale", { locale });
        router.replace("/");
        router.refresh();
      }}
    >
      <RoomChoice rooms={rooms} selected={room} onSelect={setRoom} t={pickerT} />
      <p className="muted text-sm" data-testid="room-info">
        {t.roomInfo}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="btn-primary w-full" disabled={!room || pending}>
        {pending ? t.joining : room ? fill(t.join, { room }) : pickerT.choose}
      </button>
    </form>
  );
}
