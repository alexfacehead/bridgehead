import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const directory = await mkdtemp(join(tmpdir(), 'bridgehead-tests-'));
try {
  for (const suite of ['gameplay', 'combat', 'setpieces', 'progression', 'discovery', 'integration']) {
    const outfile = join(directory, suite + '.mjs');
    await build({ entryPoints: ['tests/' + suite + '.ts'], bundle: true, platform: 'node', format: 'esm', outfile });
    await import(pathToFileURL(outfile).href);
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
