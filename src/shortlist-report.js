import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { captureRoot } from './storage.js';
import { groupLocations } from './location-variants.js';
import { screen } from './screen-job.js';

const cities = [
  ['Pune', /\b(?:pune|poona)\b/i],
  ['Mumbai', /\b(?:mumbai|bombay)\b/i],
  ['Bengaluru', /\b(?:bengaluru|bangalore|bangaluru)\b/i],
  ['Hyderabad', /\b(?:hyderabad|hyaderabad)\b/i],
];
const bands = ['Apply first', 'Good prospects', 'Review for fit'];
export const cell = value => String(value ?? '').replace(/\s+/g, ' ').trim().replace(/[|[\]\\]/g, '\\$&');

function cityRank(location) {
  const index = cities.findIndex(([, pattern]) => pattern.test(location || ''));
  return index < 0 ? cities.length : index;
}

export function rankListings(listings) {
  const relevant = listings.map(screen).filter(Boolean);
  for (const job of relevant) job.city = cityRank(job.location);
  relevant.sort((a, b) => a.city - b.city || a.tier - b.tier || b.score - a.score || a.id.localeCompare(b.id));
  return relevant;
}

export async function writeShortlist(platform, listings, context) {
  const relevant = rankListings(listings);
  const groups = groupLocations(relevant);
  const report = ['# ' + platform + ' QA application shortlist', '', context, '',
    listings.length + ' listings screened · ' + relevant.length + ' relevant listings · ' + groups.length + ' ranked entries', '',
    'Location order: Pune → Mumbai → Bengaluru → Hyderabad → other locations. A multi-city listing takes its highest preferred city. Within each city, listings are sorted by résumé fit. Other locations for the same company and title retain their application links.', ''];
  let lastCity = -1;
  for (const [index, job] of groups.entries()) {
    if (job.city !== lastCity) {
      lastCity = job.city;
      report.push('## ' + (cities[job.city]?.[0] || 'Other locations'), '',
        '| Rank | Role and application | Company and location | Experience | Résumé matches | Priority and reason |',
        '| ---: | --- | --- | --- | --- | --- |');
    }
    const options = job.alternatives.map(alt => '[' + cell(alt.location) + ' · ' + alt.id + '](<' + alt.url + '>)');
    const location = [job.location || 'Location unspecified', job.workplace].filter(Boolean).map(cell).join(' · ');
    const company = cell(job.company) + ' · ' + location + (options.length ? '<br>Other listings: ' + options.join(' / ') : '');
    const role = '[' + cell(job.title) + '](<' + job.url + '>)' + (job.linkLabel ? '<br>' + cell(job.linkLabel) : '');
    report.push('| ' + (index + 1) + ' | ' + role + ' | ' + company + ' | ' + cell(job.experience || 'Unspecified') +
      ' | ' + cell(job.matches.join(', ') || 'No explicit résumé skill match') + ' | ' + bands[job.tier] + ' · ' + cell(job.reason) + ' |');
    if (groups[index + 1]?.city !== job.city) report.push('');
  }
  if (!groups.length) report.push('No eligible QA listings in this capture.', '');
  const target = await saveReport(platform.toLowerCase() + '-shortlist.md', report);
  console.log('Ranked ' + relevant.length + ' relevant listings in ' + target);
}

export async function saveReport(filename, report) {
  const folder = join(captureRoot, 'shortlists');
  await mkdir(folder, { recursive: true });
  const target = join(folder, filename);
  const temporary = target + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, report.join('\n'));
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
  return target;
}
