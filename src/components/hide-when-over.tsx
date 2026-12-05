"use client";

import { useEffect, useState, type ReactNode } from "react";

/** Shows its children until `endsAt` (a timestamp), also on a page nobody reloads. */
export function HideWhenOver({ endsAt, children }: { endsAt: number; children: ReactNode }) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    // Right away when already over; setTimeout tops out at about 24 days, bookings are weeks ahead at most.
    const left = Math.max(0, endsAt - Date.now());
    const timer = setTimeout(() => setOver(true), Math.min(left, 2_000_000_000));
    return () => clearTimeout(timer);
  }, [endsAt]);
  return over ? null : <>{children}</>;
}
