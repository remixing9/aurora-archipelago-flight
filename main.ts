// Aurora Archipelago — Lantern Run: entrypoint for the make.fun flight-game
// bounty. The game itself is the static site under game/ (canvas chase-cam
// flight over a volcanic archipelago, zero network, zero assets). This
// program hands it in: it copies game/ and screenshots/ beside this file
// into the output directory and writes dossier.json with the vendored
// make.fun library, exactly the summary the judge reads.
//
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   MAKEFUN_OUTPUT_DIR=/tmp/lantern-out node main.ts
// Play it by serving game/ with any static server, e.g.
//   npx serve game        (or open game/index.html in Chrome)

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The dossier caps the scorer enforces: 160 KiB of source text for the
// judge's outline, at most four screenshots of 256 KiB each, and the
// game tree well inside the platform's file and byte limits.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('Aurora Archipelago handed in: game/, screenshots/, dossier.json written.');
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: dossier refused — ${err.message}`);
  process.exitCode = 1;
}
