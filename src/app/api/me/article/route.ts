import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getArticleReader } from "@/server/readers/library";

const headers = { "Cache-Control": "private, no-store" };

/** The signed-in reader's own state for one article: saved, collections, followed topics. */
export async function GET(request: Request) {
  const articleId = new URL(request.url).searchParams.get("id") ?? "";
  const user = await getCurrentUser();
  if (!user) return Response.json({ signedIn: false }, { headers });
  const reader = await getArticleReader(getDb(), user, articleId);
  return Response.json({ signedIn: true, ...reader }, { headers });
}
