"use server";

import { refresh } from "next/cache";

import { MAX_BOUNDARY_BYTES } from "@/lib/geo/boundary";
import { decideClaim, EntityAdminError } from "@/server/admin/entities";
import {
  addBoundary,
  addEvent,
  addFamilyLink,
  addPosition,
  addReign,
  CERTAINTIES,
  reviewBoundary,
  setOffice,
  TimelineAdminError,
} from "@/server/admin/timelines";
import { assertPermission, ForbiddenError } from "@/server/auth/session";
import { getDb } from "@/server/db/client";

export type TimelineState = { ok: boolean; message: string } | null;

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "");
const sourceOf = (f: FormData) => ({
  sourceId: text(f, "sourceId"),
  newTitle: text(f, "newTitle"),
  newUrl: text(f, "newUrl"),
  locator: text(f, "locator"),
});
const ADDED = "Added. An editor checks it against its source before readers see it.";

/** Every decision in the Timeline Manager, by `intent`. */
export async function timelineAction(
  _prev: TimelineState,
  formData: FormData,
): Promise<TimelineState> {
  const db = getDb();
  const intent = text(formData, "intent");
  try {
    let message = ADDED;
    switch (intent) {
      case "decide": {
        const actor = await assertPermission("claim:verify");
        const decision = text(formData, "decision");
        if (decision !== "VERIFIED" && decision !== "REJECTED" && decision !== "UNVERIFIED") {
          return { ok: false, message: "Unknown decision." };
        }
        const certainty = CERTAINTIES.find((c) => c === text(formData, "certainty"));
        await decideClaim(db, actor, text(formData, "claimId"), decision, certainty);
        message =
          decision === "VERIFIED"
            ? "Verified. Readers can see it now."
            : decision === "REJECTED"
              ? "Rejected. It will not be shown."
              : "Returned to unverified.";
        break;
      }
      case "event":
        await addEvent(db, await assertPermission("entity:edit"), {
          title: text(formData, "title"),
          type: text(formData, "type"),
          date: text(formData, "date"),
          certainty: text(formData, "certainty"),
          realmId: text(formData, "realmId"),
          locationId: text(formData, "locationId"),
          source: sourceOf(formData),
        });
        break;
      case "reign":
        await addReign(db, await assertPermission("entity:edit"), {
          personId: text(formData, "personId"),
          officeId: text(formData, "officeId"),
          start: text(formData, "start"),
          end: text(formData, "end"),
          ordinal: text(formData, "ordinal"),
          certainty: text(formData, "certainty"),
          source: sourceOf(formData),
        });
        break;
      case "family":
        await addFamilyLink(db, await assertPermission("entity:edit"), {
          fromId: text(formData, "fromId"),
          toId: text(formData, "toId"),
          type: text(formData, "type"),
          certainty: text(formData, "certainty"),
          source: sourceOf(formData),
        });
        break;
      case "position":
        await addPosition(db, await assertPermission("entity:edit"), {
          entityId: text(formData, "entityId"),
          latitude: text(formData, "latitude"),
          longitude: text(formData, "longitude"),
          certainty: text(formData, "certainty"),
          source: sourceOf(formData),
        });
        break;
      case "office":
        await setOffice(db, await assertPermission("claim:verify"), {
          officeId: text(formData, "officeId"),
          realmId: text(formData, "realmId"),
          type: text(formData, "type"),
        });
        message = "Office saved.";
        break;
      case "border": {
        const actor = await assertPermission("entity:edit");
        const file = formData.get("file");
        if (!(file instanceof File) || file.size === 0) {
          return { ok: false, message: "Choose a GeoJSON file." };
        }
        if (file.size > MAX_BOUNDARY_BYTES) {
          return {
            ok: false,
            message: "The file is larger than 2 MB. Simplify the outline first.",
          };
        }
        await addBoundary(db, actor, {
          entityId: text(formData, "entityId"),
          label: text(formData, "label"),
          file: await file.text(),
          start: text(formData, "start"),
          end: text(formData, "end"),
          sourceName: text(formData, "sourceName"),
          sourceUrl: text(formData, "sourceUrl"),
          attribution: text(formData, "attribution"),
          licenseId: text(formData, "licenseId"),
          approximate: formData.get("exact") !== "yes",
        });
        message = "Border added. An editor approves it before it is on the map.";
        break;
      }
      case "border_approve":
      case "border_reject": {
        const actor = await assertPermission("claim:verify");
        const approve = intent === "border_approve";
        await reviewBoundary(
          db,
          actor,
          text(formData, "boundaryId"),
          approve ? "APPROVED" : "REJECTED",
        );
        message = approve ? "Approved. It is on the map now." : "Rejected. It is not on the map.";
        break;
      }
      default:
        return { ok: false, message: "Unknown action." };
    }
    refresh();
    return { ok: true, message };
  } catch (error) {
    if (error instanceof ForbiddenError)
      return { ok: false, message: "You do not have permission to do that." };
    if (error instanceof TimelineAdminError || error instanceof EntityAdminError)
      return { ok: false, message: error.message };
    return { ok: false, message: "Something went wrong. Nothing was changed." };
  }
}
