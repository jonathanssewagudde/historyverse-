"use client";

import { useSyncExternalStore } from "react";

import { supportedLocales, type LocaleCode } from "@/config/site";

/**
 * Interface language. English text is the key, so anything untranslated simply stays English.
 * Pages are prerendered in English; the reader's choice is kept in this browser and applied after
 * loading, which keeps public pages static. Only the chosen language's file is downloaded.
 */
type Messages = Record<string, string>;
interface Snapshot {
  locale: LocaleCode;
  messages: Messages;
}

const STORAGE_KEY = "hv-locale";
const ENGLISH: Snapshot = { locale: "en", messages: {} };

const loaders: Record<Exclude<LocaleCode, "en">, () => Promise<{ default: Messages }>> = {
  fr: () => import("./messages/fr.json"),
  es: () => import("./messages/es.json"),
  ar: () => import("./messages/ar.json"),
  pt: () => import("./messages/pt.json"),
  sw: () => import("./messages/sw.json"),
  de: () => import("./messages/de.json"),
  zh: () => import("./messages/zh.json"),
  hi: () => import("./messages/hi.json"),
};

let snapshot = ENGLISH;
let started = false;
let latest = 0;
const listeners = new Set<() => void>();

async function apply(locale: LocaleCode) {
  const request = ++latest;
  let next = ENGLISH;
  if (locale !== "en") {
    try {
      next = { locale, messages: (await loaders[locale]()).default };
    } catch {
      return; // The file could not be loaded: stay in the current language.
    }
  }
  if (request !== latest) return; // A later choice won.
  snapshot = next;
  listeners.forEach((l) => l());
}

export function setLocale(locale: LocaleCode) {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Storage unavailable: the choice lasts for this visit.
  }
  void apply(locale);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!started) {
    started = true;
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      const known = supportedLocales.find((l) => l.code === stored);
      if (known && known.code !== "en") void apply(known.code);
    } catch {
      // Storage unavailable: English.
    }
  }
  return () => listeners.delete(listener);
}

export function useT() {
  const { locale, messages } = useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => ENGLISH,
  );
  return {
    locale,
    dir: supportedLocales.find((l) => l.code === locale)!.dir,
    t: (text: string) => messages[text] ?? text,
    isTranslated: (text: string) => text in messages,
  };
}
