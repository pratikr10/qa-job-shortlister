import { resolve } from 'node:path';
import { loadCapture } from './naukri-store.js';
import { writeShortlist } from './shortlist-report.js';

export async function loadNaukriListings(legacyDir) {
  const { meta, pages } = await loadCapture(legacyDir);
  if (pages.length !== meta.pages) throw new Error('Incomplete capture.');
  const jobs = new Map();
  let total = 0;
  for (let n=1; n<=meta.pages; n++) {
    const data = pages[n - 1];
    if (data.page !== n || data.jobAge !== '1' || data.experience !== '3' || data.query !== meta.query) throw new Error('Unexpected page or filters on page ' + n);
    for (const c of data.cards) {
      const url = new URL(c.url);
      if (url.origin !== 'https://www.naukri.com' || !url.pathname.endsWith(c.id)) throw new Error('Unexpected link for ' + c.id);
      if (!jobs.has(c.id)) jobs.set(c.id,c);
      total++;
    }
  }
  if (jobs.size !== meta.unique || total !== meta.listings) throw new Error('Incomplete capture.');
  return { listings: [...jobs.values()], meta };
}
async function main() {
  if (process.argv.length > 3) throw new Error('Usage: npm run shortlist:naukri [-- <legacy capture directory>]');
  const { listings, meta } = await loadNaukriListings(process.argv[2] && resolve(process.argv[2]));
  await writeShortlist('Naukri', listings, meta.query + ' · Last 1 day · Search experience 3 years · ' +
    meta.pages + ' results pages · ' + new Date(meta.completedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }));
}
if (import.meta.main) main().catch(error => { console.error(error.message); process.exitCode = 1; });
