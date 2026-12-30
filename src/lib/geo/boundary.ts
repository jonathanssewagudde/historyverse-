/**
 * Read a border file (GeoJSON) for the historical map. Everything is checked before it is stored:
 * only areas are accepted, in WGS 84 longitude/latitude, with closed rings and a sane size.
 */

export type Position = [number, number];
export interface MultiPolygon {
  type: "MultiPolygon";
  coordinates: Position[][][];
}

export const MAX_BOUNDARY_BYTES = 2 * 1024 * 1024;
export const MAX_BOUNDARY_POINTS = 20_000;

export class BoundaryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BoundaryError";
  }
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function readRing(ring: unknown): Position[] {
  if (!Array.isArray(ring) || ring.length < 4) {
    throw new BoundaryError(
      "Each outline needs at least four points, the last equal to the first.",
    );
  }
  const points = ring.map((p): Position => {
    if (!Array.isArray(p) || typeof p[0] !== "number" || typeof p[1] !== "number") {
      throw new BoundaryError("A point is not a longitude/latitude pair.");
    }
    const [lon, lat] = p as number[];
    if (
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      Math.abs(lon!) > 180 ||
      Math.abs(lat!) > 90
    ) {
      throw new BoundaryError(
        "Coordinates must be WGS 84 longitude and latitude in degrees. Convert projected files first.",
      );
    }
    // About one metre; more digits only suggest a precision historical borders never had.
    return [Math.round(lon! * 1e5) / 1e5, Math.round(lat! * 1e5) / 1e5];
  });
  const [a, z] = [points[0]!, points.at(-1)!];
  if (a[0] !== z[0] || a[1] !== z[1]) throw new BoundaryError("An outline is not closed.");
  return points;
}

function polygonsOf(node: unknown): Position[][][] {
  if (!isObject(node)) throw new BoundaryError("This is not a GeoJSON file.");
  switch (node.type) {
    case "FeatureCollection":
      if (!Array.isArray(node.features)) throw new BoundaryError("The file has no features.");
      return node.features.flatMap(polygonsOf);
    case "Feature":
      return polygonsOf(node.geometry);
    case "Polygon":
      if (!Array.isArray(node.coordinates)) throw new BoundaryError("A polygon has no outline.");
      return [node.coordinates.map(readRing)];
    case "MultiPolygon":
      if (!Array.isArray(node.coordinates)) throw new BoundaryError("A polygon has no outline.");
      return node.coordinates.map((p: unknown) => {
        if (!Array.isArray(p)) throw new BoundaryError("A polygon has no outline.");
        return p.map(readRing);
      });
    default:
      throw new BoundaryError(
        `Only areas (Polygon, MultiPolygon) can be shown as borders, not ${String(node.type ?? "this")}.`,
      );
  }
}

export function parseBoundary(text: string): MultiPolygon {
  if (new TextEncoder().encode(text).byteLength > MAX_BOUNDARY_BYTES) {
    throw new BoundaryError("The file is larger than 2 MB. Simplify the outline first.");
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new BoundaryError("This is not a GeoJSON file.");
  }
  const coordinates = polygonsOf(json).filter((p) => p.length > 0);
  if (coordinates.length === 0) throw new BoundaryError("The file contains no area.");
  const points = coordinates.flat().reduce((n, ring) => n + ring.length, 0);
  if (points > MAX_BOUNDARY_POINTS) {
    throw new BoundaryError(
      `The outline has ${points} points; the limit is ${MAX_BOUNDARY_POINTS}. Simplify it first.`,
    );
  }
  return { type: "MultiPolygon", coordinates };
}
