"use client";

import { Headphones, Pause, Play, Square } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { T } from "@/components/i18n/t";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/store";
import { speechChunks } from "@/lib/speech/chunks";

const SPEEDS = [0.8, 1, 1.2, 1.5];
const noop = () => () => {};

/** Headings and paragraphs of the article text, without the citation numbers. */
function readableText(targetId: string): string[] {
  const root = document.getElementById(targetId);
  const parts = root?.querySelectorAll<HTMLElement>("h1, [data-listen] h2, [data-listen] p") ?? [];
  return [...parts].map((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("sup").forEach((s) => s.remove());
    const text = copy.textContent ?? "";
    return /^H\d$/.test(el.tagName) && !/[.!?]$/.test(text) ? `${text}.` : text;
  });
}

/** Reads the article aloud with a voice the reader's browser already has. Free, no account. */
export function ListenButton({ targetId }: { targetId: string }) {
  const supported = useSyncExternalStore(
    noop,
    () => "speechSynthesis" in window,
    () => false,
  );
  const { t } = useT();
  const [status, setStatus] = useState<"idle" | "playing" | "paused">("idle");
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState(false);
  const queue = useRef<string[]>([]);
  const position = useRef(0);
  /** Every start gets a number, so events from a cancelled reading are ignored. */
  const run = useRef(0);

  function speakFrom(index: number, rate: number) {
    const id = ++run.current;
    const synth = window.speechSynthesis;
    synth.cancel();
    const voices = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en"));
    // A voice on the device works offline and sends nothing anywhere.
    const voice = voices.find((v) => v.localService) ?? voices[0];
    const next = (i: number) => {
      if (id !== run.current) return;
      position.current = i;
      const text = queue.current[i];
      if (text === undefined) return setStatus("idle");
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en";
      if (voice) utterance.voice = voice;
      utterance.rate = rate;
      utterance.onend = () => next(i + 1);
      utterance.onerror = () => {
        if (id !== run.current) return;
        setError(true);
        setStatus("idle");
      };
      synth.speak(utterance);
    };
    next(index);
  }

  function start() {
    queue.current = speechChunks(readableText(targetId));
    setError(false);
    setStatus("playing");
    speakFrom(0, speed);
  }
  // Pausing stops after remembering the piece, because some browsers never resume a paused voice.
  function pause() {
    run.current += 1;
    window.speechSynthesis.cancel();
    setStatus("paused");
  }
  function resume() {
    setStatus("playing");
    speakFrom(position.current, speed);
  }
  function stop() {
    run.current += 1;
    window.speechSynthesis.cancel();
    setStatus("idle");
  }

  useEffect(
    () => () => {
      run.current += 1;
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    },
    [],
  );

  if (!supported) return null;
  return (
    <>
      {status === "idle" && (
        <Button variant="outline" size="sm" onClick={start}>
          <Headphones aria-hidden /> <T>Listen</T>
        </Button>
      )}
      {status !== "idle" && (
        <>
          <Button variant="outline" size="sm" onClick={status === "playing" ? pause : resume}>
            {status === "playing" ? <Pause aria-hidden /> : <Play aria-hidden />}
            <T>{status === "playing" ? "Pause" : "Resume"}</T>
          </Button>
          <Button variant="outline" size="sm" onClick={stop}>
            <Square aria-hidden /> <T>Stop</T>
          </Button>
          <select
            aria-label={t("Speed")}
            value={speed}
            onChange={(e) => {
              const rate = Number(e.target.value);
              setSpeed(rate);
              if (status === "playing") speakFrom(position.current, rate);
            }}
            className="h-9 rounded-full border border-input bg-background px-3 font-mono text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
          <span className="basis-full text-xs text-muted-foreground" role="status">
            {status === "playing" ? "Reading aloud" : "Paused"} with your browser&apos;s computer
            voice, not a human narrator.
          </span>
        </>
      )}
      {error && (
        <span role="status" className="basis-full text-xs text-destructive">
          Your browser could not read this aloud. It may have no English voice installed.
        </span>
      )}
    </>
  );
}
