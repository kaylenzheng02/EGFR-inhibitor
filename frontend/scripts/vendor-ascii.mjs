/*
 * Copies the parts of ascii-magic-art the frontispiece needs out of
 * node_modules and into public/vendor/ascii-magic, which is committed.
 *
 * Why vendor it at all: index.html used to load the runtime straight from
 * www.ascii-magic.com. That is a third-party module executing in the page with
 * no integrity hash, and a silent single point of failure if the domain ever
 * lapses — while the fonts right next to it are self-hosted precisely to avoid
 * that. The package is MIT (LICENSE and NOTICE are copied with it), and the
 * piece used here is not one of the two scenes NOTICE excepts.
 *
 * The runtime resolves its own pieces relative to import.meta.url: a path
 * ending in /runtime/ascii.js makes it look one folder up, which is why the
 * layout below is preserved rather than flattened.
 *
 *   npm run vendor:ascii
 */

import { copyFile, mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const from = join(here, "..", "node_modules", "ascii-magic-art");
const to = join(here, "..", "public", "vendor", "ascii-magic");

/* Only what this page loads: the custom element, its renderer, the shared
   toolbox, and the one piece. Not all 734 pieces. */
const FILES = [
  "runtime/ascii.js",
  "runtime/player.js",
  "runtime/canvas.js",
  "runtime/glyphs.js",
  "lib/kit.js",
  "pieces/transverse-longitudinal.js",
  "LICENSE",
  "NOTICE",
];

await rm(to, { recursive: true, force: true });
for (const file of FILES) {
  const target = join(to, file);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(join(from, file), target);
}
console.log(`vendored ${FILES.length} files into public/vendor/ascii-magic`);
