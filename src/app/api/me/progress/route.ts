import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { LibraryError, recordProgress } from "@/server/readers/library";

/**
 * How far a signed-in reader got, sent with `keepalive` so it arrives even when they leave the
 * page. The session cookie is SameSite=Lax, so other sites cannot send this on a reader's behalf.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const body = (await request.json().catch(() => null)) as {
    articleId?: unknown;
    progress?: unknown;
  } | null;
  if (typeof body?.articleId !== "string" || typeof body.progress !== "number")
    return new Response(null, { status: 400 });
  try {
    await recordProgress(getDb(), user, body.articleId, body.progress);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof LibraryError) return new Response(null, { status: 404 });
    throw error;
  }
}
