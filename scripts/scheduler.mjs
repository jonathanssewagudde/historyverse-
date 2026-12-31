/**
 * Calls the publishing endpoint every five minutes. Needs SCHEDULER_TARGET and CRON_SECRET.
 * Any other scheduler can do the same with one POST request; see DEPLOYMENT.md.
 */
const { SCHEDULER_TARGET, CRON_SECRET, SCHEDULER_INTERVAL_SECONDS = "300" } = process.env;
if (!SCHEDULER_TARGET || !CRON_SECRET) {
  console.error("SCHEDULER_TARGET and CRON_SECRET are required.");
  process.exit(1);
}
process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));

const log = (level, message, data) =>
  process.stdout.write(
    `${JSON.stringify({ level, scope: "scheduler", message, time: new Date().toISOString(), data })}\n`,
  );

for (;;) {
  try {
    const res = await fetch(SCHEDULER_TARGET, {
      method: "POST",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
      signal: AbortSignal.timeout(120_000),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) log("error", "run failed", { status: res.status });
    else if (body?.published?.length || body?.failed?.length)
      log("info", "publications run", { published: body.published, failed: body.failed });
  } catch (error) {
    log("error", "site not reachable", { error: error instanceof Error ? error.name : "unknown" });
  }
  await new Promise((resolve) => setTimeout(resolve, Number(SCHEDULER_INTERVAL_SECONDS) * 1000));
}
