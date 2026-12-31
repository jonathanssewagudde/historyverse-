"use server";

import { refresh } from "next/cache";

import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { performLibraryAction, type LibraryState } from "@/server/readers/action";
import { markAllRead } from "@/server/readers/notifications";

/** From library and collection pages: the page shows the change at once. */
export async function libraryAction(
  _prev: LibraryState,
  formData: FormData,
): Promise<LibraryState> {
  const result = await performLibraryAction(formData);
  if (result?.ok) refresh();
  return result;
}

/** From an article page, which updates its own buttons. */
export async function articleLibraryAction(formData: FormData): Promise<LibraryState> {
  return performLibraryAction(formData);
}

export async function markReadAction(): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  await markAllRead(getDb(), user.id);
  refresh();
}
