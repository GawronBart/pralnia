"use client";

import { useEffect, useRef, useState } from "react";

/** The time, kept right at each of `moments` also on a page left open (a slot starts or ends). */
export function useNowAt(moments: number[], initialNow: number): number {
  const [now, setNow] = useState(initialNow);
  const synced = useRef(false);
  const coming = moments.filter((at) => at > now);
  const next = coming.length ? Math.min(...coming) : null;
  useEffect(() => {
    // First the browser's own clock (the page may be older than this moment), then each change.
    const at = synced.current ? next : Date.now();
    if (at === null) return;
    const wait = Math.min(Math.max(0, at - Date.now() + 50), 2_000_000_000);
    const timer = setTimeout(() => {
      synced.current = true;
      setNow(Date.now());
    }, wait);
    return () => clearTimeout(timer);
  }, [next, now]);
  return now;
}
