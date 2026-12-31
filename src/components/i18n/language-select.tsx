"use client";

import { useId } from "react";

import { LanguageNote } from "@/components/i18n/language-note";
import { T } from "@/components/i18n/t";
import { supportedLocales, type LocaleCode } from "@/config/site";
import { setLocale, useT } from "@/lib/i18n/store";

export function LanguageSelect() {
  const id = useId();
  const { locale } = useT();
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-semibold">
        <T>Language</T>
      </label>
      <select
        id={id}
        value={locale}
        onChange={(e) => setLocale(e.target.value as LocaleCode)}
        className="h-11 w-full rounded-full border border-input bg-background px-4 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {supportedLocales.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.name}
          </option>
        ))}
      </select>
      <p className="text-xs text-muted-foreground">
        <LanguageNote />
      </p>
    </div>
  );
}
