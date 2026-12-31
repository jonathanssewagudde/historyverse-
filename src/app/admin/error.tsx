"use client";

import { Failed } from "@/components/site/failed";

export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  return <Failed error={error} retry={retry} home={{ href: "/admin", label: "Studio overview" }} />;
}
