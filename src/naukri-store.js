import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { captureRoot } from './storage.js';
export const folder = join(captureRoot, 'naukri');
const snapshot = join(folder, 'cards.json');
const read = async path => JSON.parse(await readFile(path, 'utf8'));

export async function publishCapture(data) {
  await mkdir(folder, { recursive: true });
  const temporary = snapshot + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, JSON.stringify(data));
    await rename(temporary, snapshot);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function readLegacy(dir) {
  const meta = await read(join(dir, 'complete.json'));
  const pages = [];
  for (let n = 1; n <= meta.pages; n++) pages.push(await read(join(dir, 'page-' + n + '.json')));
  return { meta, pages };
}

export async function loadCapture(legacyDir) {
  if (legacyDir) return readLegacy(legacyDir);
  try {
    return await read(snapshot);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  // Existing installations may have only the original cards-*/page-N.json layout.
  await mkdir(folder, { recursive: true });
  let latest;
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('cards-')) continue;
    const dir = join(folder, entry.name);
    try {
      const meta = await read(join(dir, 'complete.json'));
      if (!latest || meta.completedAt > latest.time) latest = { dir, time: meta.completedAt };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  if (!latest) throw new Error('No completed Naukri capture. Run npm run capture:naukri first.');
  return readLegacy(latest.dir);
}
