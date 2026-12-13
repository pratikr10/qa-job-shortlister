import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('a live refresh replaces old IDs and rolls back an incomplete publication', async t => {
  const original = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'fresh-jobs-'));
  t.after(() => {
    process.chdir(original);
    rmSync(dir, { recursive: true, force: true });
  });
  process.chdir(dir);
  const { freshCapture, historyPath } = await import('../src/storage.js');
  writeFileSync(historyPath(), 'history');
  const first = freshCapture();
  writeFileSync('captures/linkedin/html/123.html', 'old');
  writeFileSync('captures/linkedin/text/123.txt', 'old');
  writeFileSync('captures/linkedin/text/notes.txt', 'personal');
  writeFileSync(join(first.stage, 'linkedin/html/456.html'), 'new');
  assert.throws(() => first.publish(true), { code: 'ENOENT' });
  first.cleanup();
  assert.deepEqual(readdirSync('captures/linkedin/html'), ['123.html']);
  assert.equal(readFileSync('captures/linkedin/text/123.txt', 'utf8'), 'old');

  const second = freshCapture();
  for (const folder of ['naukri', 'shortlists']) mkdirSync(join(second.stage, folder));
  for (const path of ['linkedin/html/456.html', 'linkedin/text/456.txt', 'naukri/cards.json',
    'shortlists/linkedin-shortlist.md', 'shortlists/naukri-shortlist.md', 'shortlists/combined-shortlist.md']) {
    writeFileSync(join(second.stage, path), 'new');
  }
  second.publish(true);
  second.cleanup();
  assert.deepEqual(readdirSync('captures/linkedin/html'), ['456.html']);
  assert.deepEqual(readdirSync('captures/linkedin/text').sort(), ['456.txt', 'notes.txt']);
  assert.equal(readFileSync(historyPath(), 'utf8'), 'history');
  const empty = freshCapture();
  empty.publish(false);
  empty.cleanup();
  assert.deepEqual(readdirSync('captures/linkedin/html'), []);
  assert.deepEqual(readdirSync('captures/linkedin/text'), ['notes.txt']);
});
