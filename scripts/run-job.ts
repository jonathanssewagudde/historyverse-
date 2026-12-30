/**
 * Run one queued job now, in this process, without waiting for a worker:
 *
 *   pnpm job:run <job id>
 *
 * For operators (a single job on a machine without Redis) and for the end-to-end tests. The job
 * must be QUEUED: jobs that still await cost approval, or already ran, are left alone.
 */
import "./_env";

import { getDb } from "@/server/db/client";
import { createJobHandlers } from "@/server/jobs/handlers";
import { getQueue } from "@/server/jobs/queue";
import { runJob } from "@/server/jobs/runner";

async function main() {
  const jobId = process.argv[2];
  if (!jobId) throw new Error("Usage: pnpm job:run <job id>");
  const db = getDb();
  const job = await db.productionJob.findUnique({ where: { id: jobId } });
  if (!job) throw new Error(`No job with id ${jobId}.`);
  const outcome = await runJob(db, jobId, createJobHandlers());
  const after = await db.productionJob.findUniqueOrThrow({ where: { id: jobId } });
  console.warn(`${job.type} ${jobId}: ${outcome}${after.error ? ` (${after.error})` : ""}`);
  await getQueue()?.close();
  await db.$disconnect();
  process.exit(outcome === "succeeded" || outcome === "skipped" ? 0 : 1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
