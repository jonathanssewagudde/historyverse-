"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { T } from "@/components/i18n/t";
import { Button } from "@/components/ui/button";
import type { QuizQuestion } from "@/lib/quiz/build";
import { cn } from "@/lib/utils";

/** One question at a time. The score stays on this page and is not stored. */
export function QuizGame({ questions: initial }: { questions: QuizQuestion[] }) {
  const router = useRouter();
  // Kept for the whole game, even if the page is refreshed in the background with a new draw.
  const [questions, setQuestions] = useState(initial);
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [score, setScore] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const done = index >= questions.length;

  useEffect(() => {
    if (index > 0) heading.current?.focus();
  }, [index]);

  if (done) {
    return (
      <section className="rounded-3xl border bg-card p-6 text-center sm:p-10">
        <h2 ref={heading} tabIndex={-1} className="text-3xl font-extrabold outline-none">
          {score} of {questions.length}
        </h2>
        <p className="mt-2 text-muted-foreground">Your score is not stored anywhere.</p>
        <Button
          className="mt-6"
          onClick={() => {
            setQuestions(initial);
            setIndex(0);
            setScore(0);
            setChoice(null);
            setChecked(false);
          }}
        >
          Play again
        </Button>
      </section>
    );
  }

  const q = questions[index]!;
  const right = choice === q.answer;
  const last = index === questions.length - 1;
  return (
    <form
      className="rounded-3xl border bg-card p-6 sm:p-8"
      onSubmit={(e) => {
        e.preventDefault();
        if (!checked) {
          if (choice === null) return;
          setChecked(true);
          if (right) setScore((s) => s + 1);
          return;
        }
        // Draw the next game while the score is shown.
        if (last) router.refresh();
        setIndex((i) => i + 1);
        setChoice(null);
        setChecked(false);
      }}
    >
      <p className="font-mono text-xs text-muted-foreground">
        question {index + 1} of {questions.length}
      </p>
      <fieldset disabled={checked} className="mt-3">
        <legend>
          <h2 ref={heading} tabIndex={-1} className="text-2xl font-bold text-balance outline-none">
            {q.kind === "year" ? (
              <>
                {q.statement}. <span className="text-primary">In which year?</span>
              </>
            ) : (
              "Which of these came first?"
            )}
          </h2>
        </legend>
        <div className={cn("mt-5 grid gap-2", q.kind === "year" && "sm:grid-cols-2")}>
          {q.options.map((o) => (
            <label
              key={o.id}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 font-medium has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50",
                choice === o.id && "border-primary bg-accent",
                checked && "cursor-default",
                checked && o.id === q.answer && "border-lime bg-lime text-lime-foreground",
              )}
            >
              <input
                type="radio"
                name="choice"
                value={o.id}
                checked={choice === o.id}
                onChange={() => setChoice(o.id)}
                className="size-4 accent-primary"
              />
              {o.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div role="status" className="mt-5">
        {checked && (
          <div className="rounded-2xl border border-dashed p-4 text-sm">
            <p className="font-bold">
              <T>{right ? "Correct" : "Not quite"}</T>
            </p>
            <p className="mt-1">{q.explanation}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {q.source && `Source: ${q.source}. `}
              {q.href && (
                <Link href={q.href as Route} className="text-primary underline underline-offset-4">
                  Read the article
                </Link>
              )}
            </p>
          </div>
        )}
      </div>
      <Button type="submit" className="mt-5" disabled={!checked && choice === null}>
        <T>{!checked ? "Check answer" : last ? "See your score" : "Next question"}</T>
      </Button>
    </form>
  );
}
