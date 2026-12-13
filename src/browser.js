import { chromium } from 'playwright';

export async function connectBrowser(endpoint = process.env.LINKEDIN_CDP_ENDPOINT) {
  const options = { timeout: 30000, noDefaults: true };
  if (endpoint) {
    return chromium.connectOverCDP(endpoint, options);
  }
  try {
    // A dedicated Chrome profile started with a debugging port is reachable here.
    return await chromium.connectOverCDP('http://127.0.0.1:9222', options);
  } catch (error) {
    // Fall back to Chrome's built-in remote debugging when no port listener exists.
    if (!error.message.includes('ECONNREFUSED')) throw error;
    return chromium.connectOverCDP('chrome', options);
  }
}
