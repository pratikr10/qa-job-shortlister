import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cardSelector, jobSearch, resultsSelector } from './locators.js';

export const postingWindows = {
  'Past 24 hours': 'r86400',
  'Past week': 'r604800',
  'Past month': 'r2592000',
};

async function searchJobs(page, loc, query, postingWindow) {
  await page.goto('https://www.linkedin.com/', { waitUntil: 'domcontentloaded' });
  if (/^\/(?:login|uas\/login|authwall|checkpoint)\b/.test(new URL(page.url()).pathname)) {
    throw new Error('LinkedIn requires sign-in or verification in the connected profile.');
  }
  await loc.search.fill(query);
  await loc.search.press('Enter');
  await loc.jobs.click();
  await page.waitForURL(url => url.pathname.startsWith('/jobs/'), { waitUntil: 'domcontentloaded' });
  const url = new URL('/jobs/search-results/', page.url());
  url.searchParams.set('keywords', query);
  url.searchParams.set('f_TPR', postingWindows[postingWindow]);
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await page.getByText(postingWindow, { exact: true }).filter({ visible: true }).first().waitFor();
  await loc.cards.first().or(loc.empty.first()).filter({ visible: true }).first().waitFor();
}

async function mountedIds(cards) {
  return cards.evaluateAll(elements => elements.map(element => {
    const key = element.getAttribute('componentkey');
    const match = /^job-card-component-ref-(\d+)$/.exec(key);
    if (!match) throw new Error(`Unexpected LinkedIn job card key: ${key}`);
    return match[1];
  }));
}

// A lazy list can mount the next batch only after its own scroll container moves.
async function scrollList(results) {
  return results.evaluate(async list => {
    let scroller = list;
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight &&
      /^(auto|scroll)$/.test(getComputedStyle(scroller).overflowY))) {
      scroller = scroller.parentElement;
    }
    scroller ??= document.scrollingElement;
    const before = scroller.scrollTop;
    scroller.scrollTop += Math.max(1, Math.floor(scroller.clientHeight * 0.8));
    // Chrome can pause animation frames when another window covers the tab.
    await new Promise(resolve => setTimeout(resolve, 80));
    return scroller.scrollTop > before;
  });
}

async function waitForMoreCards(page, mounted) {
  const keys = mounted.map(id => `job-card-component-ref-${id}`);
  const selector = `${resultsSelector} ${cardSelector}`;
  try {
    await page.waitForFunction(({ selector, keys }) =>
      Array.from(document.querySelectorAll(selector)).some(card => !keys.includes(card.getAttribute('componentkey'))),
    { selector, keys }, { timeout: 2000, polling: 150 });
    return true;
  } catch (error) {
    if (error.name === 'TimeoutError') return false;
    throw error;
  }
}

async function detailHtml(loc, id) {
  // Click the title text so a nested Dismiss button cannot receive the click.
  const title = loc.cardFor(id).locator('p').first();
  // A background tab may never pass Playwright's animation-frame stability
  // check. Activate the title directly and verify the selected job ID below.
  await title.evaluate(element => element.click());
  const details = loc.detailsFor(id);
  const description = details.getByRole('heading', { name: 'About the job', exact: true })
    .locator('xpath=../following-sibling::*[1]').getByTestId('expandable-text-box');
  const loaded = description.filter({ hasText: /\S/ });
  await loaded.waitFor({ state: 'attached' });
  // The sample contains the full description in the DOM even when visually collapsed.
  return loaded.evaluate(box => box.closest('[data-sdui-screen$=".SemanticJobDetails"]').outerHTML);
}

async function saveHtml(folder, id, html) {
  // Publish a complete snapshot so an interrupted write cannot truncate an earlier capture.
  const destination = join(folder, `${id}.html`);
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, html, 'utf8');
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function advancePage(page, loc) {
  if (!await loc.nextPage.isVisible() || !await loc.nextPage.isEnabled()) return false;
  const current = loc.results.locator('button[aria-current="true"], button[aria-current="page"]');
  const marker = await current.evaluateAll(buttons => buttons[0]?.getAttribute('aria-label') ?? null);
  const oldKeys = await loc.cards.evaluateAll(cards => cards.map(card => card.getAttribute('componentkey')).join(','));
  await loc.nextPage.evaluate(button => button.click());
  // LinkedIn may update the page number before replacing the cards.
  await page.waitForFunction(({ resultsSelector, cardSelector, oldKeys, marker }) => {
    const list = document.querySelector(resultsSelector);
    if (!list) return false;
    const selected = list.querySelector('button[aria-current="true"], button[aria-current="page"]');
    const keys = Array.from(list.querySelectorAll(cardSelector), card => card.getAttribute('componentkey'));
    return keys.length && keys.join(',') !== oldKeys && (!marker || selected?.getAttribute('aria-label') !== marker);
  }, { resultsSelector, cardSelector, oldKeys, marker }, { polling: 150 });
  return true;
}

export async function captureJobs(page, query, postingWindow, folder, savedIds = []) {
  const loc = jobSearch(page);
  await searchJobs(page, loc, query, postingWindow);
  const attempted = new Set(savedIds);
  const failed = [];
  let saved = 0;
  if (await loc.empty.first().isVisible()) return { saved, failed };
  await mkdir(folder, { recursive: true });

  const completedPages = new Set();
  do {
    // A promoted job can appear on multiple pages. Track page membership separately from capture attempts.
    const pageIds = new Set();
    while (true) {
      await loc.cards.first().waitFor();
      const mounted = await mountedIds(loc.cards);
      for (const id of mounted) pageIds.add(id);
      const nextId = mounted.find(id => !attempted.has(id));
      if (!nextId) {
        if (await scrollList(loc.results)) continue;
        // Allow for cards appended asynchronously when the list reaches the bottom.
        if (await waitForMoreCards(page, mounted)) continue;
        break;
      }
      attempted.add(nextId);
      let html;
      try {
        html = await detailHtml(loc, nextId);
      } catch (error) {
        failed.push(nextId);
        console.error(`Job ${nextId}: ${error.message}`);
      }
      if (html) {
        await saveHtml(folder, nextId, html);
        saved++;
        console.log(`Saved ${nextId}.html`);
      }
      if (!await loc.cards.first().isVisible()) await loc.back.click();
    }
    const signature = [...pageIds].sort().join(',');
    if (completedPages.has(signature)) throw new Error('LinkedIn returned a repeated results page.');
    completedPages.add(signature);
    console.log(`Page ${completedPages.size}: ${pageIds.size} distinct job IDs: ${[...pageIds].join(', ')}`);
  } while (await advancePage(page, loc));
  return { saved, failed };
}
