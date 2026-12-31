"use client";

import { useEffect } from "react";

/**
 * Links to a section of an article (from Ask History or a documentary card) arrive before the
 * streamed text does, so there is nothing to scroll to at first. This scrolls once the text is in.
 */
export function ScrollToHash() {
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (id) document.getElementById(id)?.scrollIntoView();
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return null;
}
