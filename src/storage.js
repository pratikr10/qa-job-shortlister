import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const captures = resolve('captures');
export const captureRoot = process.env.JOB_CAPTURE_STAGE || captures;
export const htmlFolder = join(captureRoot, 'linkedin', 'html');
export const textFolder = join(captureRoot, 'linkedin', 'text');
const data = resolve('data');

function moveLegacy(source, destination) {
  if (!existsSync(source)) return;
  if (existsSync(destination)) {
    throw new Error('Both files exist. Resolve the conflict before continuing: ' + source + ' and ' + destination);
  }
  renameSync(source, destination);
}

export function prepareLinkedIn() {
  mkdirSync(htmlFolder, { recursive: true });
  mkdirSync(textFolder, { recursive: true });
  if (captureRoot !== captures) return;
  const oldText = join(captures, 'text');
  for (const name of readdirSync(captures)) {
    if (/^\d+\.html$/.test(name)) moveLegacy(join(captures, name), join(htmlFolder, name));
  }
  try {
    for (const name of readdirSync(oldText)) {
      if (/^\d+\.txt$/.test(name)) moveLegacy(join(oldText, name), join(textFolder, name));
    }
    rmdirSync(oldText);
  } catch (error) {
    // A concurrent migration may have finished, or unrelated files may remain.
    if (!['ENOENT', 'ENOTEMPTY'].includes(error.code)) throw error;
  }
}

// Keep the previous snapshot until every requested step has finished.
// Move only generated files so personal files and legacy folders survive.
export function freshCapture() {
  prepareLinkedIn();
  const stage = mkdtempSync(join(captures, '.run-'));
  mkdirSync(join(stage, 'linkedin', 'html'), { recursive: true });
  mkdirSync(join(stage, 'linkedin', 'text'), { recursive: true });
  const backup = join(stage, 'previous');
  const changes = [];
  let keepBackup = false;

  function move(from, to, path) {
    const source = join(from, path);
    const destination = join(to, path);
    renameSync(source, destination);
    changes.push({ source, destination });
  }

  function publish(combined) {
    const folders = [['linkedin/html', /^\d+\.html$/], ['linkedin/text', /^\d+\.txt$/]];
    if (combined) {
      folders.push(['naukri', /^cards\.json$/], ['shortlists', /^(linkedin|naukri|combined)-shortlist\.md$/]);
    }
    const lock = join(captures, '.publishing');
    mkdirSync(lock);
    try {
      for (const [folder, pattern] of folders) {
        mkdirSync(join(backup, folder), { recursive: true });
        mkdirSync(join(captures, folder), { recursive: true });
        for (const name of readdirSync(join(captures, folder))) {
          if (pattern.test(name)) move(captures, backup, join(folder, name));
        }
        for (const name of readdirSync(join(stage, folder))) {
          if (pattern.test(name)) move(stage, captures, join(folder, name));
        }
      }
    } catch (error) {
      keepBackup = true;
      for (const { source, destination } of changes.reverse()) renameSync(destination, source);
      keepBackup = false;
      throw error;
    } finally {
      rmdirSync(lock);
    }
  }
  function cleanup() {
    if (keepBackup) console.error('Recovery files retained at ' + stage);
    else rmSync(stage, { recursive: true, force: true });
  }
  return { stage, publish, cleanup };
}

export function historyPath() {
  mkdirSync(data, { recursive: true });
  const legacy = join(captures, 'applications.sqlite');
  const target = join(data, 'applications.sqlite');
  if (['-wal', '-shm', '-journal'].some(suffix => existsSync(legacy + suffix))) {
    throw new Error('Close the legacy SQLite database and checkpoint it before migrating ' + legacy);
  }
  moveLegacy(legacy, target);
  moveLegacy(join(captures, 'screening-answers.json'), join(data, 'screening-answers.json'));
  return target;
}
