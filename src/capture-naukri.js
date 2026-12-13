import { connectBrowser } from './browser.js';
import { folder, publishCapture } from './naukri-store.js';

const home = 'https://www.naukri.com';
const query = 'Automation test engineer, SDET, Quality engineer';
const filters = { jobAge: '1', experience: '3' };

function card(job) {
  const label = type => job.placeholders?.find(item => item.type === type)?.label;
  const id = String(job.jobId ?? '');
  const url = new URL(job.jdURL, home);
  if (!/^\d+$/.test(id) || url.origin !== home || !url.pathname.endsWith(id) || !job.title) {
    throw new Error('Unexpected Naukri job card or listing link for ' + id);
  }
  return {
    id, title: job.title, company: job.companyName, skills: job.tagsAndSkills || '',
    experience: job.experienceText || label('experience'), min: job.minimumExperience, max: job.maximumExperience,
    location: label('location'), salary: label('salary'), url: url.href,
    employerUrl: /^https?:\/\//i.test(job.companyApplyUrl || '') ? job.companyApplyUrl : undefined,
    applied: job.isApplied === true,
  };
}

async function capture(page) {
  await page.bringToFront();
  await page.goto(home, { waitUntil: 'domcontentloaded' });
  const bar = page.locator('#ni-gnb-searchbar');
  await bar.getByRole('button', { name: 'Search jobs here' }).click();
  const input = bar.getByRole('textbox', { name: 'Enter keyword, designation, or companies' });
  await input.fill(query);
  await input.press('Enter');
  await page.waitForURL(u => u.origin === home && u.pathname.includes('-jobs'));
  let url = new URL(page.url());
  const signatures = new Set();
  const seen = new Set();
  const pages = [];
  let listings = 0;
  for (let n = 1; ; n++) {
    url.searchParams.set('k', query.toLowerCase());
    for (const [k,v] of Object.entries(filters)) url.searchParams.set(k,v);
    const [response] = await Promise.all([
      page.waitForResponse(r => {
        const u = new URL(r.url());
        return u.origin === home && u.pathname === '/jobapi/v3/search' && r.request().method() === 'GET' &&
          u.searchParams.get('keyword')?.toLowerCase() === query.toLowerCase() &&
          Number(u.searchParams.get('pageNo') || 1) === n &&
          Object.entries(filters).every(([key,value]) => u.searchParams.get(key) === value);
      }, { timeout: 45000 }),
      page.goto(url.href, { waitUntil: 'domcontentloaded' }),
    ]);
    if (!response.ok()) throw new Error('HTTP ' + response.status() + ' on results page ' + n);
    const data = await response.json();
    if (!Array.isArray(data.jobDetails)) throw new Error('Missing job cards on page ' + n);
    const cards = data.jobDetails.map(card);
    const signature = cards.map(c => c.id).sort().join(',');
    if (signatures.has(signature)) throw new Error('Repeated result set on page ' + n);
    signatures.add(signature);
    const total = Number(data.noOfJobs);
    if (!Number.isFinite(total)) throw new Error('Missing result count on page ' + n);
    pages.push({ page: n, query, ...filters, total, cards });
    cards.forEach(c => seen.add(c.id));
    listings += cards.length;
    console.log('Page ' + n + ': ' + cards.length + ' cards (' + seen.size + ' unique)');
    if (cards.length) {
      // Wait for the current document's cards before inspecting its pagination controls.
      await page.locator('a[href*="' + cards[0].id + '"]').first().waitFor({ state: 'attached' });
    }
    const next = page.getByRole('link', { name: /^next(?: page)?$/i }).first();
    if (!await next.isVisible() || !await next.isEnabled()) {
      if (total > n * 20) throw new Error('Pagination ended before the reported result count.');
      const meta = { query, ...filters, pages:n, listings, unique:seen.size, lastReportedTotal:total, completedAt:new Date().toISOString() };
      await publishCapture({ meta, pages });
      return;
    }
    const nextUrl = new URL(await next.getAttribute('href'), home);
    if (nextUrl.origin !== home || !nextUrl.pathname.endsWith('-' + (n+1))) throw new Error('Unexpected Next link on page ' + n);
    url = nextUrl;
  }
}

async function main() {
  const browser = await connectBrowser(process.env.NAUKRI_CDP_ENDPOINT || null);
  let page;
  try {
    console.log('Saving completed capture to ' + folder);
    page = await browser.contexts()[0].newPage();
    await capture(page);
  } finally {
    try { await page?.close(); } finally { await browser.close(); }
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
