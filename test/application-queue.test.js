import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { employerKey } from '../src/application-queue.js';

test('Workday job links match across locations and apply routes', () => {
  const base = 'https://acme.wd5.myworkdayjobs.com';
  assert.equal(employerKey(base + '/en-US/Careers/job/Pune/Engineer_R-392'),
    employerKey(base + '/Careers/job/Mumbai/Test_R-392/apply?source=linkedin'));
  assert.equal(employerKey(base + '/Careers'), undefined);
  assert.notEqual(employerKey('https://careers.example/jobs?jobId=11'), employerKey('https://careers.example/jobs?jobId=12'));
});

test('only one worker can reserve a cross-board match and history survives capture replacement', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'qa-queue-'));
  t.after(() => rm(folder, {recursive: true, force: true}));
  const capture = join(folder, 'captures');
  await mkdir(join(capture, 'text'), {recursive: true});
  await mkdir(join(capture, 'naukri'));
  const card = { id: '222', title: 'SDET', company: 'Acme', location: 'Mumbai', skills: 'Playwright', min: 1, url: 'https://www.naukri.com/job-listings-test-222' };
  async function saveCard(c) {
    await writeFile(join(capture, 'naukri', 'cards.json'), JSON.stringify({
      meta: { pages: 1, query: 'QA', unique: 1, listings: 1 },
      pages: [{ page: 1, query: 'QA', jobAge: '1', experience: '3', cards: [c] }],
    }));
  }
  await saveCard(card);
  await writeFile(join(capture, 'text', '111.txt'),
    'Job role: SDET\nCompany: ACME\nJob ID: 111\nLocation: Pune\nLinkedIn job URL: https://www.linkedin.com/jobs/view/111/\n\nAbout the job\n\nPlaywright automation testing');
  const script = resolve('src/application-queue.js');
  const run = (...args) => promisify(execFile)(process.execPath, [script,...args], {cwd: folder});
  const results = await Promise.allSettled([run('start','linkedin:111'), run('start','naukri:222')]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.match(results.find(r => r.status === 'rejected').reason.stderr, /Already pending/);
  const ref = results[0].status === 'fulfilled' ? 'linkedin:111' : 'naukri:222';
  await run('release', ref);
  const destination = 'https://acme.wd5.myworkdayjobs.com/Careers/job/Pune/Test_R-392';
  await run('start', 'naukri:222', destination);
  await run('confirm', 'naukri:222');
  await run('confirm', 'naukri:222');
  await saveCard({...card, id:'333', url: 'https://www.naukri.com/job-listings-test-333',
    company:'Acme India', title:'QA automation engineer', employerUrl: destination + '/apply'});
  await assert.rejects(run('start', 'naukri:333'), err => /Already submitted/.test(err.stderr));
  const report = await readFile(join(capture, 'shortlists', 'combined-shortlist.md'), 'utf8');
  assert.match(report, /0 application candidates available/);
  assert.match(report, /Submitted groups: 1/);
});
