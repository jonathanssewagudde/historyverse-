import { connection } from "next/server";
import { Suspense } from "react";

import { getDb } from "@/server/db/client";
import { publishedTopicPaths } from "@/server/home/topics";

type Render = (paths: Record<string, string>) => React.ReactNode;

/**
 * Homepage subjects, shown as planned until the database says an article about them is published.
 * Read on every request, so a takedown shows at once.
 */
export function LiveTopics({ names, render }: { names: string[]; render: Render }) {
  return (
    <Suspense fallback={render({})}>
      <Live names={names} render={render} />
    </Suspense>
  );
}

async function Live({ names, render }: { names: string[]; render: Render }) {
  await connection();
  return render(await publishedTopicPaths(getDb(), names).catch(() => ({})));
}
