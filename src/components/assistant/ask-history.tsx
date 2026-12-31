"use client";

import { Sparkles } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useActionState, useId } from "react";

import { askAction, type AskState } from "@/app/(public)/ask-history/actions";
import { EvidenceList } from "@/components/history/evidence-list";
import { T } from "@/components/i18n/t";
import { Button } from "@/components/ui/button";
import { keepValues } from "@/components/ui/keep-values";
import type { Answer } from "@/server/assistant/ask";

export function AskHistory() {
  const id = useId();
  const [state, send, pending] = useActionState<AskState, FormData>(askAction, null);
  return (
    <div className="space-y-8">
      <form onSubmit={keepValues(send)} className="rounded-3xl border bg-card p-5 sm:p-6">
        <label htmlFor={id} className="block font-semibold">
          <T>Your question</T>
        </label>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row">
          <input
            id={id}
            name="question"
            required
            maxLength={300}
            autoComplete="off"
            placeholder="A person, a place, a year…"
            aria-describedby={`${id}-note`}
            className="h-12 min-w-0 flex-1 rounded-full border border-input bg-background px-5 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
          <Button type="submit" size="lg" className="h-12" disabled={pending}>
            {pending ? "Looking…" : <T>Ask</T>}
          </Button>
        </div>
        <p id={`${id}-note`} className="mt-3 text-xs text-muted-foreground">
          Questions in English work best. They are not stored.
        </p>
      </form>
      <div aria-live="polite" aria-busy={pending}>
        {state?.message && (
          <p className="rounded-3xl border border-dashed border-destructive/60 p-5 text-sm">
            {state.message}
          </p>
        )}
        {state?.answer && <AnswerView answer={state.answer} />}
      </div>
    </div>
  );
}

function AnswerView({ answer }: { answer: Answer }) {
  if (answer.mode === "none") {
    return (
      <section className="rounded-3xl border border-dashed bg-card/60 p-6 sm:p-8">
        <h2 className="text-xl font-bold">We have nothing sourced on this yet</h2>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">
          No published article or verified fact covers “{answer.question}”. Ask History does not
          guess. Try a name, a place or a year, or{" "}
          <Link href="/explore" className="text-primary underline underline-offset-4">
            see what is published
          </Link>
          .
        </p>
      </section>
    );
  }
  const number = new Map(answer.passages.map((p, i) => [p.id, i + 1]));
  return (
    <div className="space-y-6">
      {answer.mode === "answer" ? (
        <section className="rounded-3xl border border-primary/60 bg-card p-6 sm:p-8">
          <p className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs">
            <Sparkles className="size-3.5" aria-hidden /> written by AI from the passages below
          </p>
          <h2 className="mt-4 text-xl font-bold text-balance">{answer.question}</h2>
          <p className="mt-3 text-lg leading-relaxed">
            {answer.sentences.map((s, i) => (
              <span key={i}>
                {s.text}
                {s.passages.map((p) => (
                  <sup key={p} className="ml-0.5 font-mono text-[0.7em]">
                    <a
                      href={`#passage-${number.get(p)}`}
                      aria-label={`Passage ${number.get(p)}`}
                      className="text-primary"
                    >
                      [{number.get(p)}]
                    </a>
                  </sup>
                ))}{" "}
              </span>
            ))}
          </p>
          <p className="mt-4 text-xs text-muted-foreground">
            AI can misread a source. Names and numbers were checked against the passages
            automatically; the meaning was not. Read the passages before relying on this.
            {answer.removed > 0 &&
              ` ${answer.removed} ${answer.removed === 1 ? "sentence was" : "sentences were"} left out because the passages did not support ${answer.removed === 1 ? "it" : "them"}.`}
          </p>
        </section>
      ) : (
        <section>
          <h2 className="text-xl font-bold text-balance">{answer.question}</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            These passages match your question best. They are quoted word for word, and no AI wrote
            an answer.
          </p>
        </section>
      )}
      <section aria-labelledby="passages-title">
        <h2 id="passages-title" className="mb-3 text-xl font-bold">
          <T>Passages</T>
        </h2>
        <ol className="space-y-3">
          {answer.passages.map((p, i) => (
            <li
              key={p.id}
              id={`passage-${i + 1}`}
              className="scroll-mt-28 rounded-3xl border bg-card p-5 target:border-primary"
            >
              <p className="text-sm font-semibold">
                <span className="mr-2 font-mono text-xs text-muted-foreground">[{i + 1}]</span>
                <Link
                  href={p.href as Route}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {p.title}
                  {p.heading && `: ${p.heading}`}
                </Link>
              </p>
              <blockquote className="mt-2 leading-relaxed whitespace-pre-line">{p.text}</blockquote>
              {p.sources.length > 0 && <EvidenceList sources={p.sources} />}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
