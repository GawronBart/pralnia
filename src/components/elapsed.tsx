"use client";

import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/format";

/**
 * Live "on the rack for…" timer. Counts from the server's start time using the
 * server clock (`serverNow`), so a wrong phone clock does not change it.
 */
export function Elapsed({ startedAt, serverNow }: { startedAt: string; serverNow: number }) {
  const start = Date.parse(startedAt);
  const [now, setNow] = useState(serverNow);

  useEffect(() => {
    const offset = serverNow - Date.now();
    const tick = () => setNow(Date.now() + offset);
    tick();
    const timer = setInterval(tick, 15_000);
    return () => clearInterval(timer);
  }, [serverNow]);

  const minutes = Math.max(0, Math.floor((now - start) / 60_000));
  return <span data-testid="elapsed">{formatDuration(minutes)}</span>;
}
