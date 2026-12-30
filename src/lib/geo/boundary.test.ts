import { describe, expect, it } from "vitest";

import { parseBoundary } from "./boundary";

const ring = [
  [30, 0],
  [33, 0],
  [33, 2],
  [30, 0],
];
const polygon = { type: "Polygon", coordinates: [ring] };

describe("parseBoundary", () => {
  it("reads polygons, features and collections into one MultiPolygon", () => {
    const expected = { type: "MultiPolygon", coordinates: [[ring]] };
    expect(parseBoundary(JSON.stringify(polygon))).toEqual(expected);
    expect(
      parseBoundary(JSON.stringify({ type: "Feature", properties: {}, geometry: polygon })),
    ).toEqual(expected);
    expect(
      parseBoundary(
        JSON.stringify({
          type: "FeatureCollection",
          features: [
            { type: "Feature", geometry: polygon },
            { type: "Feature", geometry: { type: "MultiPolygon", coordinates: [[ring]] } },
          ],
        }),
      ).coordinates,
    ).toHaveLength(2);
  });

  it.each([
    ["not json", /not a GeoJSON file/],
    ["[]", /not a GeoJSON file/],
    [JSON.stringify({ type: "Point", coordinates: [30, 0] }), /Only areas/],
    [JSON.stringify({ type: "FeatureCollection", features: [] }), /contains no area/],
    [JSON.stringify({ type: "Polygon", coordinates: [ring.slice(0, 3)] }), /at least four points/],
    [
      JSON.stringify({ type: "Polygon", coordinates: [[...ring.slice(0, 3), [31, 1]]] }),
      /not closed/,
    ],
    [
      JSON.stringify({
        type: "Polygon",
        coordinates: [
          [
            [500000, 0],
            [500001, 0],
            [500001, 1],
            [500000, 0],
          ],
        ],
      }),
      /WGS 84/,
    ],
  ])("refuses %s", (text, message) => {
    expect(() => parseBoundary(text)).toThrow(message);
  });

  it("limits the size", () => {
    const many = Array.from({ length: 20_001 }, (_, i) => [i / 1000, 0]);
    const text = JSON.stringify({ type: "Polygon", coordinates: [[...many, many[0]]] });
    expect(() => parseBoundary(text)).toThrow(/points; the limit is 20000/);
  });
});
