import type { Metadata } from "next";
import { Suspense } from "react";
import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { selectAll } from "@/lib/select-all";
import { formatDateTime } from "@/lib/format";
import { getRequestTime } from "@/lib/request-time";
import { getDictionary } from "@/i18n/server";
import { compareRoomCodes } from "@shared/rooms";
import { Loading } from "@/components/loading";
import { RoomPicker } from "./room-picker";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).room.title };
}

export default function RoomPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Room />
    </Suspense>
  );
}

async function Room() {
  const [profile, t] = await Promise.all([getCurrentProfile(), getDictionary()]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">{t.room.title}</h1>
        <p className="muted mt-1 text-sm">{t.room.intro}</p>
      </div>
      <Suspense fallback={<p className="muted">{t.room.loadingRooms}</p>}>
        <Picker profile={profile} t={t} />
      </Suspense>
    </div>
  );
}

async function Picker({
  profile,
  t,
}: {
  profile: Awaited<ReturnType<typeof getCurrentProfile>>;
  t: Awaited<ReturnType<typeof getDictionary>>;
}) {
  const supabase = await createClient();
  const [{ data: rooms, error }, { data: limits }] = await Promise.all([
    // Active rooms with the sheet's names for them (aliases like 103B1 for 103B).
    selectAll((from, to) => supabase.rpc("room_choices").order("code").range(from, to)),
    supabase.from("profiles").select("room_changed_at").eq("id", profile.id).single(),
  ]);

  if (error) return <p className="error">{t.room.loadError}</p>;

  // Mirrors the database trigger; it only decides what the page says.
  const nextChange =
    profile.role !== "admin" && profile.roomCode && limits?.room_changed_at
      ? Date.parse(limits.room_changed_at) + 24 * 60 * 60 * 1000
      : null;
  const locked = nextChange !== null && nextChange > getRequestTime();

  const choices = (rooms ?? []).sort((a, b) => compareRoomCodes(a.code, b.code));
  return (
    <>
      {locked && (
        <p className="notice" role="status">
          {t.room.locked(formatDateTime(new Date(nextChange).toISOString()))}
        </p>
      )}
      <RoomPicker rooms={choices} current={profile.roomCode} t={t.roomPicker} />
    </>
  );
}
