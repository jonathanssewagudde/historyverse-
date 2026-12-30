// MapLibre starts its worker from a URL, which bundlers rewrite. Serve the matching version's
// worker from our own origin instead. Runs before `dev` and `build`.
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const from = path.resolve("node_modules/maplibre-gl/dist");
const to = path.resolve("public/map/vendor");
mkdirSync(to, { recursive: true });
for (const file of ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"]) {
  copyFileSync(path.join(from, file), path.join(to, file));
}
