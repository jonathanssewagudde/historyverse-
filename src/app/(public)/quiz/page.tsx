import { CircleHelp } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";

import { EmptyState } from "@/components/home/empty-state";
import { QuizGame } from "@/components/quiz/quiz-game";
import { buildQuiz, MIN_FACTS } from "@/lib/quiz/build";
import { getDb } from "@/server/db/client";
import { getQuizFacts } from "@/server/history/evidence";
import { quizRandom } from "@/server/quiz-seed";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Quiz",
  description: "Test yourself on verified, sourced history.",
  path: "/quiz",
});

export default function QuizPage({ searchParams }: PageProps<"/quiz">) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 font-mono text-xs text-muted-foreground">
        <span aria-hidden>🧠</span> no pressure
      </p>
      <Suspense
        fallback={<div className="h-96 animate-pulse rounded-3xl bg-muted" aria-busy="true" />}
      >
        <Quiz searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Quiz({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { about: raw } = await searchParams;
  const slug = typeof raw === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(raw) ? raw : undefined;
  const { about, facts } = await getQuizFacts(getDb(), slug);
  const questions = buildQuiz(facts, quizRandom());
  return (
    <>
      <h1 className="text-4xl font-extrabold sm:text-5xl">{about ? `Quiz: ${about}` : "Quiz"}</h1>
      <p className="mt-2 mb-8 max-w-2xl text-muted-foreground">
        Questions are made from verified dates, and every answer shows its source.
      </p>
      {questions.length > 0 ? (
        <QuizGame questions={questions} />
      ) : (
        <EmptyState icon={CircleHelp} title="Not enough verified facts for a quiz yet">
          A quiz needs at least {MIN_FACTS} verified, sourced events in different years. It starts
          by itself once editors have checked them.
        </EmptyState>
      )}
    </>
  );
}
