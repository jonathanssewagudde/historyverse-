"use client";

import { Check, Languages } from "lucide-react";

import { LanguageNote } from "@/components/i18n/language-note";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supportedLocales } from "@/config/site";
import { setLocale, useT } from "@/lib/i18n/store";

/** Language choice in the header; phones find it in the menu. */
export function LanguageMenu() {
  const { locale, t } = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="hidden sm:inline-flex"
          aria-label={t("Language")}
        >
          <Languages className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {supportedLocales.map((l) => (
          <DropdownMenuItem key={l.code} onSelect={() => setLocale(l.code)}>
            <span lang={l.code} dir={l.dir}>
              {l.name}
            </span>
            {l.code === locale && (
              <>
                <Check className="ml-auto" aria-hidden />
                <span className="sr-only"> (current)</span>
              </>
            )}
          </DropdownMenuItem>
        ))}
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          <LanguageNote />
        </DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
