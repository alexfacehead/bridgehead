// Builds and runs tests/balance.ts (see `npm run balance`).
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const directory = await mkdtemp(join(tmpdir(), 'bridgehead-balance-'));
try {
  const outfile = join(directory, 'balance.mjs');
  await build({ entryPoints: ['tests/balance.ts'], bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error' });
  await import(pathToFileURL(outfile).href);
} finally {
  await rm(directory, { recursive: true, force: true });
}
