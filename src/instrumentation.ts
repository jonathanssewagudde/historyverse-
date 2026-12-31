import type { Instrumentation } from "next";

/**
 * Called by Next.js for every error on the server that no page handled. The log line has the
 * digest readers see, so a report can be matched to it. The address is logged without its query
 * and without headers, because those can hold searches or cookies.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportServerError } = await import("@/server/analytics/errors");
  await reportServerError(error, request, context);
};
