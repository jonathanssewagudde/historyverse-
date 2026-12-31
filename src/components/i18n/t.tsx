"use client";

import { useT } from "@/lib/i18n/store";

/**
 * Interface text in the reader's language. The page itself is English, so translated text carries
 * its own language and direction for screen readers and right-to-left scripts.
 */
export function T({ children }: { children: string }) {
  const { t, locale, dir, isTranslated } = useT();
  if (!isTranslated(children)) return children;
  return (
    <span lang={locale} dir={dir}>
      {t(children)}
    </span>
  );
}
