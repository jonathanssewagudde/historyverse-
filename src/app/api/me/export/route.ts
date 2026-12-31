import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { exportAccount } from "@/server/users/account";

/** A signed-in person's own data, as a JSON file. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  return new Response(JSON.stringify(await exportAccount(getDb(), user.id), null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="historyverse-my-data.json"',
      "Cache-Control": "private, no-store",
    },
  });
}
