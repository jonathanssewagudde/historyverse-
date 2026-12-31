import "server-only";

import { hasPermission } from "@/lib/auth/roles";
import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  clearHistory,
  createCollection,
  deleteCollection,
  LibraryError,
  recordProgress,
  setBookmark,
  setCollectionPublic,
  setFollow,
  setInCollection,
  setKeepHistory,
} from "./library";

export type LibraryState = { ok: boolean; message: string } | null;

const FAILED = "Something went wrong. Nothing was changed.";

/** Every change a reader makes to their own library, by `intent`. */
export async function performLibraryAction(formData: FormData): Promise<LibraryState> {
  const text = (name: string) => String(formData.get(name) ?? "");
  const on = text("on") === "1";
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.role, "bookmark:manage"))
    return { ok: false, message: "Sign in to do that." };
  const db = getDb();
  try {
    switch (text("intent")) {
      case "bookmark":
        await setBookmark(db, user, text("articleId"), on);
        return { ok: true, message: on ? "Saved to your library." : "Removed from your library." };
      case "follow":
        await setFollow(db, user, text("categoryId"), on);
        return {
          ok: true,
          message: on ? "Following. New articles appear in Notifications." : "Not following.",
        };
      case "history":
        await setKeepHistory(db, user, on);
        return {
          ok: true,
          message: on
            ? "Reading history is on."
            : "Reading history is off, and what was kept is deleted.",
        };
      case "clear-history":
        await clearHistory(db, user);
        return { ok: true, message: "Reading history cleared." };
      case "progress":
        await recordProgress(db, user, text("articleId"), Number(text("progress")));
        return { ok: true, message: "" };
      case "create-collection": {
        const id = await createCollection(db, user, {
          title: text("title"),
          description: text("description"),
        });
        if (text("articleId")) await setInCollection(db, user, id, text("articleId"), true);
        return { ok: true, message: "Collection created. Only you can see it." };
      }
      case "delete-collection":
        await deleteCollection(db, user, text("collectionId"));
        return { ok: true, message: "Collection deleted. The articles themselves are unchanged." };
      case "collect":
        await setInCollection(db, user, text("collectionId"), text("articleId"), on);
        return { ok: true, message: on ? "Added to the collection." : "Taken out." };
      case "publish-collection":
        await setCollectionPublic(db, user, text("collectionId"), on);
        return {
          ok: true,
          message: on ? "Everyone can see this collection now." : "Only you can see it now.",
        };
      default:
        return { ok: false, message: "Unknown action." };
    }
  } catch (error) {
    return { ok: false, message: error instanceof LibraryError ? error.message : FAILED };
  }
}
