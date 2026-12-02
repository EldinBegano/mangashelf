import { browser } from 'wxt/browser';

/**
 * Fetch a page from inside an open tab of the same site. Cloudflare often challenges the
 * extension's own requests for chapter pages, but a request made by the page itself carries
 * the visitor's clearance and passes. Requests go one at a time with a pause in between, so a
 * long series queue doesn't look like a burst.
 */

const GAP_MS = 1500;
let chain: Promise<unknown> = Promise.resolve();

export function fetchHtmlInTab(url: string, incognito = false): Promise<string> {
  const run = chain.then(() => fetchOnce(url, incognito));
  chain = run.catch(() => {}).then(() => new Promise((r) => setTimeout(r, GAP_MS)));
  return run;
}

async function fetchOnce(url: string, incognito: boolean): Promise<string> {
  const host = new URL(url).hostname;
  const tabs = (await browser.tabs.query({})).filter((t) => {
    try {
      return t.id !== undefined && !t.discarded && t.incognito === incognito && new URL(t.url ?? '').hostname === host;
    } catch {
      return false;
    }
  });
  if (tabs.length === 0) {
    throw new Error(`The site's Cloudflare check blocked this chapter. Keep a ${host} tab open while chapters download, then retry.`);
  }
  // The active tab first: it is the one most likely to have passed the check.
  tabs.sort((a, b) => Number(b.active) - Number(a.active));
  const [result] = await browser.scripting.executeScript({
    target: { tabId: tabs[0]!.id! },
    world: 'MAIN',
    func: async (target: string) => {
      const res = await fetch(target, { credentials: 'same-origin' });
      return { status: res.status, text: await res.text() };
    },
    args: [url],
  });
  const page = result?.result as { status: number; text: string } | undefined;
  if (!page) throw new Error(`Couldn't fetch ${url} through its tab`);
  return page.text;
}
