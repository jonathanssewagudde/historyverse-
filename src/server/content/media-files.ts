import "server-only";

import { createHash } from "node:crypto";

import type { PrismaClient } from "@/generated/prisma/client";
import type { StorageProvider } from "@/server/providers/contracts";
import type { CommonsFile } from "@/server/sources/commons/client";
import type { SourceHttpClient } from "@/server/sources/http";
import { contentKey } from "@/server/storage/local";

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** One of Wikimedia's standard thumbnail widths; other widths may be refused. */
export const THUMBNAIL_WIDTH = 1280;

/**
 * Direct URL of a Commons file on upload.wikimedia.org. Files live under a path derived from the
 * MD5 of their underscored name, e.g. "Mutesa_I.jpg" → /6/6e/Mutesa_I.jpg. Going straight to the
 * upload server avoids a redirect through commons.wikimedia.org (one request instead of two).
 *
 * The original is used when it is small enough; larger images and SVGs (which browsers should
 * not be served from our storage as-is) use a rendered thumbnail of a standard width.
 */
export function commonsFileUrl(sourceRef: string, originalWidth: number | null): string {
  const name = sourceRef.replace(/^File:/, "").replace(/ /g, "_");
  const hash = createHash("md5").update(name).digest("hex");
  const dir = `${hash[0]}/${hash.slice(0, 2)}`;
  const encoded = encodeURIComponent(name);
  const isSvg = /\.svg$/i.test(name);
  if (!isSvg && originalWidth !== null && originalWidth <= THUMBNAIL_WIDTH) {
    return `https://upload.wikimedia.org/wikipedia/commons/${dir}/${encoded}`;
  }
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${dir}/${encoded}/${THUMBNAIL_WIDTH}px-${encoded}${isSvg ? ".png" : ""}`;
}

/** Record a Commons file with its licence and attribution. Nothing is downloaded or approved. */
export async function saveCommonsFile(db: PrismaClient, file: CommonsFile) {
  const { license } = file;
  const licenseRow = await db.mediaLicense.upsert({
    where: { code: license.code },
    create: {
      code: license.code,
      name: license.name,
      family: license.family,
      url: license.url,
      requiresAttribution: license.requiresAttribution,
      allowsCommercialUse: license.allowsCommercialUse,
      allowsDerivatives: license.allowsDerivatives,
      requiresShareAlike: license.requiresShareAlike,
      publishable: license.publishable,
    },
    update: {},
  });
  const data = {
    title: file.title.replace(/^File:/, "").replace(/\.[a-z0-9]+$/i, ""),
    description: file.description,
    creator: file.creator,
    sourceUrl: file.descriptionUrl,
    licenseId: licenseRow.id,
    attribution: file.attribution,
    mimeType: file.mimeType,
    width: file.width,
    height: file.height,
  };
  return db.mediaAsset.upsert({
    where: { sourceName_sourceRef: { sourceName: "Wikimedia Commons", sourceRef: file.title } },
    // Whether this is a photograph, artwork or map is an editorial judgement, so it starts
    // UNCLASSIFIED and pending review.
    create: {
      ...data,
      kind: "UNCLASSIFIED",
      sourceName: "Wikimedia Commons",
      sourceRef: file.title,
    },
    update: data,
  });
}

/**
 * Record the Commons files an article names that are not in the library yet, so that loading the
 * article can attach them. Returns the names Commons has no usable record of.
 */
export async function importCommonsFiles(
  deps: {
    db: PrismaClient;
    commons: { getFiles(names: string[]): Promise<CommonsFile[]> };
  },
  sourceRefs: string[],
): Promise<{ added: string[]; missing: string[] }> {
  const known = await deps.db.mediaAsset.findMany({
    where: { sourceName: "Wikimedia Commons", sourceRef: { in: sourceRefs } },
    select: { sourceRef: true },
  });
  const wanted = sourceRefs.filter((ref) => !known.some((k) => k.sourceRef === ref));
  if (wanted.length === 0) return { added: [], missing: [] };
  const files = await deps.commons.getFiles(wanted);
  for (const file of files) await saveCommonsFile(deps.db, file);
  return {
    added: files.map((f) => f.title),
    missing: wanted.filter((ref) => !files.some((f) => f.title === ref)),
  };
}

export interface FetchResult {
  mediaId: string;
  status: "stored" | "already-stored" | "failed" | "skipped";
  detail?: string;
}

/**
 * Download Commons files for the given media assets into storage. Files are content-addressed,
 * so re-running is cheap and never duplicates data. Only image types are accepted.
 */
export async function fetchCommonsMedia(
  deps: { db: PrismaClient; storage: StorageProvider; http: SourceHttpClient },
  mediaIds: string[],
): Promise<FetchResult[]> {
  const results: FetchResult[] = [];
  for (const id of mediaIds) {
    const asset = await deps.db.mediaAsset.findUnique({ where: { id } });
    if (!asset || asset.sourceName !== "Wikimedia Commons" || !asset.sourceRef) {
      results.push({ mediaId: id, status: "skipped", detail: "not a Wikimedia Commons asset" });
      continue;
    }
    if (asset.storageKey && (await deps.storage.get(asset.storageKey))) {
      results.push({ mediaId: id, status: "already-stored" });
      continue;
    }
    try {
      const file = await deps.http.getBytes(commonsFileUrl(asset.sourceRef, asset.width));
      const mime = file.contentType.split(";")[0]!.trim().toLowerCase();
      const ext = EXTENSIONS[mime];
      if (!ext) throw new Error(`unexpected content type ${mime}`);
      const { key, sha256 } = contentKey(file.body, ext);
      await deps.storage.put(key, file.body, mime);
      await deps.db.mediaAsset.update({
        where: { id },
        data: {
          storageKey: key,
          checksum: sha256,
          mimeType: mime,
          bytes: BigInt(file.body.byteLength),
        },
      });
      results.push({ mediaId: id, status: "stored" });
    } catch (error) {
      results.push({
        mediaId: id,
        status: "failed",
        detail: error instanceof Error ? error.message : "error",
      });
    }
  }
  return results;
}
