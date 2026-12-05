"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * The app installed on a phone comes back from the background with the page it
 * rendered long ago (bookings that are over, laundry already collected). After
 * a minute away the page is fetched again; timers keep running meanwhile.
 */
export function RefreshOnReturn({ afterMs = 60_000 }: { afterMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    let hiddenAt: number | null = null;
    function onChange() {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt !== null && Date.now() - hiddenAt > afterMs) router.refresh();
    }
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [router, afterMs]);
  return null;
}
