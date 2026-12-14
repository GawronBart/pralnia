"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

const CLASS = "text-base font-semibold tracking-tight";

/**
 * The app's name in the header. Plain text before this phone has joined: a tap
 * would lead to /witaj and lose the group link.
 */
export function HomeLink() {
  return (
    <Suspense fallback={<span className={CLASS}>Pralnia DS3</span>}>
      <Name />
    </Suspense>
  );
}

function Name() {
  const pathname = usePathname();
  if (pathname.startsWith("/dolacz/") || pathname === "/jezyk") return <span className={CLASS}>Pralnia DS3</span>;
  return (
    <Link href="/" className={CLASS}>
      Pralnia DS3
    </Link>
  );
}
