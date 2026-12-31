import { connection } from "next/server";
import { Suspense } from "react";

import { AskHistory } from "@/components/assistant/ask-history";
import { getDb } from "@/server/db/client";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Ask History",
  description: "Ask a question and get an answer only from published, cited articles.",
  path: "/ask-history",
});

export default function AskHistoryPage() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6">
      <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 font-mono text-xs text-muted-foreground">
        <span aria-hidden>💬</span> receipts included
      </p>
      <h1 className="text-4xl font-extrabold sm:text-5xl">Ask History</h1>
      <p className="mt-2 mb-8 max-w-2xl text-muted-foreground">
        Answers come only from published articles and facts an editor has verified. If nothing
        covers your question, you are told so.{" "}
        <Suspense fallback={null}>
          <Coverage />
        </Suspense>
      </p>
      <AskHistory />
    </div>
  );
}

async function Coverage() {
  await connection();
  const n = await getDb().article.count({
    where: { status: { in: ["PUBLISHED", "UPDATED"] }, deletedAt: null },
  });
  return `${n} ${n === 1 ? "article is" : "articles are"} published so far.`;
}
