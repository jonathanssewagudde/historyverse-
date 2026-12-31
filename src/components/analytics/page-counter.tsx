"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";

let counted = "";
let first = true;

function Counter() {
  const path = usePathname();
  const params = useSearchParams();
  const q = path === "/search" ? params.get("q") : null;

  useEffect(() => {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.globalPrivacyControl || nav.doNotTrack === "1") return;
    const visit = q ? `${path}?${q}` : path;
    if (visit === counted) return; // the same view, re-rendered or filtered
    counted = visit;
    let from: string | undefined;
    if (first && document.referrer) from = new URL(document.referrer).hostname;
    first = false;
    fetch("/api/count", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path, from, q: q ?? undefined }),
    }).catch(() => {});
  }, [path, q]);

  return null;
}

/** Counts page views without cookies or identifiers. See /privacy for exactly what is sent. */
export function PageCounter() {
  return (
    <Suspense fallback={null}>
      <Counter />
    </Suspense>
  );
}
