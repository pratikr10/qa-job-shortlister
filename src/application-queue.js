import { DatabaseSync } from 'node:sqlite';
import { historyPath } from './storage.js';
import { loadLinkedInListings } from './shortlist.js';
import { loadNaukriListings } from './shortlist-naukri.js';
import { cell, rankListings, saveReport } from './shortlist-report.js';

const normalize = value => (value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

// Use identifiers from job-specific destinations. A careers homepage, redirect token
// or unqualified requisition number is insufficient evidence of a shared vacancy.
export function employerKey(link) {
  if (!URL.canParse(link)) return;
  const url = new URL(link);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return;
  const host = url.hostname.toLowerCase();
  if (/(^|\.)(linkedin\.com|naukri\.com|lnkd\.in)$/.test(host)) return;
  const path = url.pathname.replace(/\/(?:apply\/?)?$|\/$/i, '');
  if (host.endsWith('.myworkdayjobs.com')) {
    const req = path.match(/\/job\/.*[_/]([a-z0-9-]*\d[a-z0-9-]*)$/i)?.[1];
    if (req) return 'workday:' + host.split('.')[0] + ':' + req.toLowerCase();
  }
  for (const [name, id] of url.searchParams) {
    if (/^(?:gh_jid|requisitionid|reqid|jobid|job_id)$/i.test(name) && /^[\w.-]*\d[\w.-]*$/.test(id)) {
      return 'job-url:' + host + path + '?' + name.toLowerCase() + '=' + id;
    }
  }
  if (!/\/(?:jobs?|positions?|requisitions?)\/.+/i.test(path) && host !== 'jobs.lever.co') return;
  if (!/\d/.test(path.split('/').pop())) return;
  const tracking = /^(?:utm_.*|gh_src|source|src|ref|referrer|iis|iisn|lang|trackingid)$/i;
  for (const name of [...url.searchParams.keys()]) if (tracking.test(name)) url.searchParams.delete(name);
  url.searchParams.sort();
  return 'job-url:' + host + path + url.search;
}

function openHistory() {
  const db = new DatabaseSync(historyPath());
  db.exec("PRAGMA busy_timeout=30000; BEGIN IMMEDIATE");
  db.exec("CREATE TABLE IF NOT EXISTS aliases (ref TEXT, alias TEXT, PRIMARY KEY(ref,alias));" +
    "CREATE TABLE IF NOT EXISTS applications (ref TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('pending','submitted')), updated TEXT NOT NULL)");
  return db;
}

// Aliases survive replacement of a capture, including when a later posting
// supplies the missing link between an old platform ID and an employer ID.
function buildIndex(db, jobs, extraRef, extraKey) {
  const add = db.prepare('INSERT OR IGNORE INTO aliases VALUES (?, ?)');
  const submitted = db.prepare("INSERT INTO applications VALUES (?, 'submitted', CURRENT_TIMESTAMP) ON CONFLICT(ref) DO UPDATE SET state='submitted', updated=CURRENT_TIMESTAMP WHERE state='pending'");
  for (const job of jobs) {
    add.run(job.ref, job.ref);
    if (normalize(job.company) && normalize(job.title)) {
      add.run(job.ref, 'family:' + JSON.stringify([normalize(job.company), normalize(job.title)]));
    }
    const key = employerKey(job.employerUrl || job.url);
    if (key) add.run(job.ref, key);
    if (job.applied) submitted.run(job.ref);
  }
  if (extraKey && db.prepare('SELECT 1 FROM aliases WHERE ref=?').get(extraRef)) add.run(extraRef, extraKey);

  return aliasIndex(db);
}

function aliasIndex(db) {
  const parents = new Map();
  function root(key) {
    let parent = parents.get(key);
    if (!parent) return key;
    while (parents.has(parent)) parent = parents.get(parent);
    parents.set(key, parent);
    return parent;
  }
  for (const {ref, alias} of db.prepare('SELECT ref,alias FROM aliases').iterate()) {
    const a = root(ref), b = root(alias);
    if (a !== b) parents.set(b, a);
  }
  return root;
}

function heldGroups(db, root) {
  const held = new Map();
  for (const row of db.prepare('SELECT ref,state FROM applications ORDER BY state').iterate()) held.set(root(row.ref), row);
  return held;
}

function changeState(db, command, ref, held, ranked) {
  if (!db.prepare('SELECT 1 FROM aliases WHERE ref=?').get(ref)) return 'Unknown listing ' + ref;
  const exact = db.prepare('SELECT state FROM applications WHERE ref=?').get(ref);
  if (command === 'start') {
    if (held) return 'Already ' + held.state + ' under ' + held.ref + '. Check that application before proceeding.';
    if (!ranked.some(job => job.ref === ref)) return 'This listing is outside the current shortlist.';
    db.prepare("INSERT INTO applications VALUES (?, 'pending', CURRENT_TIMESTAMP)").run(ref);
  } else if (command === 'confirm') {
    // Also allows importing a known earlier submission from a board or receipt.
    db.prepare("INSERT INTO applications VALUES (?, 'submitted', CURRENT_TIMESTAMP) ON CONFLICT(ref) DO UPDATE SET state='submitted', updated=CURRENT_TIMESTAMP WHERE state='pending'").run(ref);
  } else {
    if (exact?.state !== 'pending') return 'Release needs the exact ID used to start a pending application.';
    db.prepare("DELETE FROM applications WHERE ref=? AND state='pending'").run(ref);
  }
}

async function report(jobs, ranked, root, held) {
  const groups = new Map();
  for (const job of ranked) {
    const key = root(job.ref);
    if (held.has(key)) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(job);
  }
  const lines = ['# Combined QA application queue', '',
    jobs.length + ' saved listings screened · ' + groups.size + ' application candidates available', '',
    'City order is Pune, Mumbai, Bengaluru, Hyderabad, then other locations. Within each city, résumé fit determines priority. Each row has one application link. An exact company and title match can group separate requisitions across cities, so check the employer ID if a row has several listings.', '',
    '| Rank | Role and route | Company and location | Experience | Résumé fit | Tracking ID | Grouped listings |',
    '| ---: | --- | --- | --- | --- | --- | --- |'];
  let rank = 0;
  for (const group of groups.values()) {
    const [job] = group;
    const role = '[' + cell(job.title) + '](<' + (job.employerUrl || job.url).replace(/>/g,'%3E').replace(/</g,'%3C') + '>)';
    const route = job.employerUrl ? 'Employer application' : job.linkLabel || 'Open Naukri listing';
    const matches = job.matches.join(', ') || 'No explicit skill match';
    const counts = new Map();
    for (const listing of group.slice(1)) {
      const source = listing.ref.split(':')[0];
      counts.set(source, (counts.get(source) || 0) + 1);
    }
    const related = [...counts].map(([source, count]) => count + ' more on ' + source).join(', ');
    lines.push('| ' + [++rank, role + '<br>' + route, cell(job.company) + ' · ' + cell(job.location || 'Unspecified'),
      cell(job.experience || 'Unspecified'), cell(matches) + '<br>' + cell(job.reason), job.ref, related || '—'].join(' | ') + ' |');
  }
  lines.push('', '## Application history', '', 'Pending and submitted groups stay out of the queue. History includes explicit submission statuses found in the captures and applications recorded with the tracker.', '');
  const statusRows = [...held.values()];
  lines.push('Pending groups: ' + statusRows.filter(r => r.state === 'pending').length + ' · Submitted groups: ' + statusRows.filter(r => r.state === 'submitted').length, '');
  for (const record of statusRows) lines.push('- ' + record.state + ' · ' + record.ref);
  lines.push('');
  const path = await saveReport('combined-shortlist.md', lines);
  console.log(lines[2] + '\n' + path);
}

async function main() {
  const [command, ref, url, ...rest] = process.argv.slice(2);
  if (command === 'check') {
    if (!/^(linkedin|naukri):\d+$/.test(ref) || url || rest.length) throw new Error('Usage: npm run applications -- check <platform:id>');
    const db = new DatabaseSync(historyPath(), { readOnly: true });
    try {
      const root = aliasIndex(db);
      const exact = db.prepare('SELECT ref,state,updated FROM applications WHERE ref=?').get(ref);
      const record = exact || heldGroups(db, root).get(root(ref));
      console.log(record ? ref + ' → ' + record.state + ' (' + record.ref + ')' : ref + ' → No recorded application. Check the portal before applying.');
    } finally {
      db.close();
    }
    return;
  }
  if (command && (!['start','confirm','release'].includes(command) || !/^(linkedin|naukri):\d+$/.test(ref) || rest.length || (url && command === 'release'))) {
    throw new Error('Usage: npm run applications -- <start|confirm|release> <platform:id> [employer-job-url]');
  }
  const extraKey = url && employerKey(url);
  if (url && !extraKey) throw new Error('Could not identify a vacancy in that URL. Check the employer requisition manually before recording the platform ID.');
  const [linkedin, naukri] = await Promise.all([loadLinkedInListings(), loadNaukriListings()]);
  const jobs = [...linkedin.map(j => ({...j, ref: 'linkedin:' + j.id})), ...naukri.listings.map(j => ({...j, ref: 'naukri:' + j.id}))];
  const ranked = rankListings(jobs);
  const db = openHistory();
  try {
    const root = buildIndex(db, jobs, ref, extraKey);
    const error = command && changeState(db, command, ref, heldGroups(db, root).get(root(ref)), ranked);
    // Commit the reservation before publishing the derived Markdown. A failed
    // report write must never make a submitted or in-progress job available.
    db.exec('COMMIT');
    db.exec('BEGIN IMMEDIATE');
    const current = buildIndex(db, [], undefined, undefined);
    await report(jobs, ranked, current, heldGroups(db, current));
    db.exec('COMMIT');
    if (error) throw new Error(error);
    if (command) console.log(command + ' recorded for ' + ref);
  } finally {
    db.close();
  }
}

if (import.meta.main) main().catch(error => { console.error(error.message); process.exitCode = 1; });
