import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { postingWindows } from './capture-jobs.js';
import { freshCapture, historyPath } from './storage.js';

function run(label, script, args = []) {
  console.log('\n' + label);
  const path = fileURLToPath(new URL(script, import.meta.url));
  const result = spawnSync(process.execPath, [path, ...args], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(label + ' failed. Remaining steps skipped.');
}

function main() {
  const args = process.argv.slice(2);
  const offline = args[0] === '--offline';
  const [query = 'Automation test engineer', date = 'Past 24 hours'] = args;
  const validDate = Object.keys(postingWindows).some(d => d.toLowerCase() === date.trim().toLowerCase());
  if (args.length > (offline ? 1 : 2) || !query.trim() || !validDate || (!offline && query.startsWith('--'))) {
    throw new Error('Usage: npm run jobs -- ["LinkedIn query" "Past 24 hours"] or npm run jobs -- --offline');
  }
  historyPath();
  const snapshot = offline ? null : freshCapture();
  try {
    if (snapshot) {
      process.env.JOB_CAPTURE_STAGE = snapshot.stage;
      run('Searching LinkedIn', 'capture.js', [query, date]);
    }
    run('Converting LinkedIn HTML', 'convert-jobs.js');
    run('Ranking LinkedIn jobs', 'shortlist.js');
    if (!offline) run('Searching Naukri', 'capture-naukri.js');
    run('Ranking Naukri cards', 'shortlist-naukri.js');
    run('Building the combined application queue', 'application-queue.js');
    snapshot?.publish(true);
    console.log('Ready: captures/shortlists/combined-shortlist.md');
  } finally {
    snapshot?.cleanup();
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
