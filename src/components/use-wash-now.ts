"use client";

import { useEffect, useRef, useState } from "react";
import { nextWashChange, type WashTerm } from "@/lib/wash-link";

/** The time for the washing link and the guide, kept right also on a page left open (a slot starts or ends). */
export function useWashNow(terms: WashTerm[], initialNow: number): number {
  const [now, setNow] = useState(initialNow);
  const synced = useRef(false);
  useEffect(() => {
    // First the browser's own clock (the page may be older than this moment), then each change.
    const at = synced.current ? nextWashChange(terms, now) : Date.now();
    if (at === null) return;
    const wait = Math.min(Math.max(0, at - Date.now() + 50), 2_000_000_000);
    const timer = setTimeout(() => {
      synced.current = true;
      setNow(Date.now());
    }, wait);
    return () => clearTimeout(timer);
  }, [terms, now]);
  return now;
}
