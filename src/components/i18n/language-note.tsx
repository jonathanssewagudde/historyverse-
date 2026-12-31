"use client";

import { T } from "@/components/i18n/t";
import { useT } from "@/lib/i18n/store";

/** What is and is not translated, said in the chosen language. */
export function LanguageNote() {
  const { locale } = useT();
  return (
    <>
      <T>Menus and buttons only. Articles are in English.</T>
      {locale !== "en" && (
        <>
          {" "}
          <T>Translated by AI, not yet checked by a native speaker.</T>
        </>
      )}
    </>
  );
}
