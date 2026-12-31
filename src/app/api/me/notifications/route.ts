import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { unreadCount } from "@/server/readers/notifications";

const headers = { "Cache-Control": "private, no-store" };

/** How many unread messages the signed-in reader has, for the dot in the header. */
export async function GET() {
  const user = await getCurrentUser();
  const unread = user ? await unreadCount(getDb(), user.id) : 0;
  return Response.json({ unread }, { headers });
}
