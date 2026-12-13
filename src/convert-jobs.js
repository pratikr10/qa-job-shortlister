import { randomUUID } from 'node:crypto';
import { readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { htmlFolder as input, textFolder as output, prepareLinkedIn } from './storage.js';
import { load } from 'cheerio';

prepareLinkedIn();
const clean = text => text.replace(/\s+/gu, ' ').trim();

function linkedIn(url) {
  return url.hostname === 'linkedin.com' || url.hostname.endsWith('.linkedin.com');
}

// Resolve only the destination embedded in the capture. No network requests.
function destination(href) {
  if (!href || href.startsWith('#')) return;
  let url = URL.parse(href, 'https://www.linkedin.com');
  if (url && linkedIn(url) && url.pathname.replace(/\/$/, '') === '/safety/go') {
    url = URL.parse(url.searchParams.get('url') || '');
  }
  if (url && ['https:', 'http:', 'mailto:'].includes(url.protocol)) return url;
}

function descriptionText(node) {
  if (node.type === 'text') return node.data.replace(/\s+/gu, ' ');
  if (node.type !== 'tag' || node.name === 'button' || node.name === 'svg') return '';
  if (node.name === 'br') return '\n';
  const content = node.children.map(descriptionText).join('');
  switch (node.name) {
    case 'p':
    case 'div':
      return '\n\n' + content.trim() + '\n\n';
    case 'ul':
    case 'ol':
      return '\n' + content.trim() + '\n';
    case 'li': {
      const list = node.parent;
      const number = list.children.filter(child => child.name === 'li').indexOf(node) + 1;
      return '\n' + (list.name === 'ol' ? number + '.' : '-') + ' ' + content.trim() + '\n';
    }
    case 'a': {
      const url = destination(node.attribs.href);
      return url && content.trim() !== url.href ? content + ' (' + url.href + ')' : content;
    }
    default:
      return content;
  }
}

function extract(html, id) {
  // LinkedIn serializes block-level lists inside inline description wrappers.
  const $ = load(html, { xml: { xmlMode: false } }, false);
  const pane = $('[data-sdui-screen$=".SemanticJobDetails"]').first();
  const title = pane.find('a[href*="/jobs/view/"]').first();
  const jobUrl = destination(title.attr('href'));
  if (!jobUrl || !linkedIn(jobUrl) || jobUrl.pathname.replace(/\/$/, '') !== '/jobs/view/' + id) {
    throw new Error('Job link does not match filename');
  }
  const role = clean(title.text());
  const companyRow = pane.find('button[aria-label="More options"]').first().parent();
  const companyName = clean(companyRow.find('p').first().text()) ||
    companyRow.find('a[aria-label^="Company, "]').first().attr('aria-label')?.replace(/^Company, |\.$/g, '');
  const heading = name => pane.find('h2,h3').filter((_, h) => clean($(h).text()) === name).first();
  const section = heading('About the job').parent().nextAll();
  // The same section can include employer-added screening requirements and benefits.
  const description = section.toArray().map(descriptionText).join('\n').replace(/[^\S\n]+/gu, ' ')
    .replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!role || !companyName || !description) throw new Error('Missing job role, company or description');

  const header = title.parents().filter((_, el) =>
    $(el).children('p').toArray().some(p => $(p).children('span').length && $(p).text().includes('·'))
  ).first();
  const metadata = header.children('p').first();
  const [location, ...details] = clean(metadata.text()).split(/\s*·\s*/);
  const badges = header.next().find('a').map((_, a) => clean($(a).text())).get().filter(Boolean);
  const workplace = badges.find(s => /^(remote|hybrid|on-site)$/i.test(s));
  const employment = badges.find(s => /^(full-time|part-time|contract|temporary|internship|volunteer|other)$/i.test(s));
  const status = heading('Application status').parent().parent();
  const statusText = status.find('p').filter((_, p) => !$(p).find('a,button').length)
    .map((_, p) => clean($(p).text())).get().filter(s => s && !/^(View resume|Go to company site)$/i.test(s)).join(' · ');
  const external = pane.find('[aria-label="Apply on company website"]').first();
  const followUp = status.find('a').filter((_, a) => clean($(a).text()) === 'Go to company site').first();
  const easy = pane.find('[aria-label="Easy Apply to this job"]').length > 0;
  const target = destination(external.attr('href') || followUp.attr('href'));
  let method = 'Not shown in capture';
  if (easy) method = 'LinkedIn Easy Apply';
  else if (external.length || followUp.length) method = 'Company site apply';

  const lines = [
    'Job role: ' + role,
    'Company: ' + companyName,
    'Job ID: ' + id,
    'LinkedIn job URL: ' + jobUrl.origin + jobUrl.pathname,
    'Application method: ' + method,
    'Company apply URL: ' + (target && !linkedIn(target) ? target.href : easy ? 'Not applicable (Easy Apply)' : 'Not present in capture'),
  ];
  if (target && linkedIn(target)) lines.push('LinkedIn apply destination: ' + target.href);
  if (statusText) lines.push('Application status at capture: ' + statusText);
  if (location) lines.push('Location: ' + location);
  for (const detail of details) {
    if (/\bago\b/i.test(detail)) lines.push('Posted at time of capture: ' + detail);
    else if (/applicant|clicked apply/i.test(detail)) lines.push('Applicant activity at capture: ' + detail);
    else lines.push(detail);
  }
  if (workplace) lines.push('Work arrangement: ' + workplace);
  if (employment) lines.push('Employment type: ' + employment);
  for (const badge of badges.filter(s => s !== workplace && s !== employment)) {
    lines.push((/\b(INR|USD|EUR|GBP)\b|[₹$€£]/i.test(badge) ? 'Listed pay: ' : 'Job detail: ') + badge);
  }
  const notes = clean(metadata.next().text());
  if (notes) lines.push('Hiring notes: ' + notes);
  return [...lines, '', 'About the job', '', description, ''].join('\n');
}

const files = (await readdir(input)).filter(name => /^\d+\.html$/.test(name)).sort();
let written = 0;
for (const name of files) {
  const id = name.slice(0, -5);
  const path = join(output, id + '.txt');
  const temporary = path + '.' + randomUUID() + '.tmp';
  try {
    const text = extract(await readFile(join(input, name), 'utf8'), id);
    await writeFile(temporary, text, 'utf8');
    await rename(temporary, path);
    written++;
  } catch (error) {
    console.error(name + ' — ' + error.message);
    process.exitCode = 1;
  } finally {
    await rm(temporary, { force: true });
  }
}
console.log(`Converted ${written} of ${files.length} captures to ${output}`);
