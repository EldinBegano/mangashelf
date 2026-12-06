import { browser } from 'wxt/browser';

/** Popup opens before it asks for a rating, once. */
export const RATE_AFTER = 5;
const OPENS_KEY = 'popupOpens';
const DONE_KEY = 'ratePromptDone';

/**
 * Review page of the store this copy came from, or undefined for copies installed from GitHub.
 * AMO builds have no update_url; GitHub's Firefox build points it at GitHub. The Chrome Web
 * Store adds its own update_url on install, and unpacked Chrome copies have none.
 */
export function reviewUrl(updateUrl: string | undefined, id: string, firefox: boolean): string | undefined {
  if (firefox) return updateUrl ? undefined : 'https://addons.mozilla.org/firefox/addon/mangashelf/reviews/';
  return updateUrl ? `https://chromewebstore.google.com/detail/${id}/reviews` : undefined;
}

/**
 * Counts this popup open and returns the review page to suggest, from the RATE_AFTER-th open
 * on, until the user answers.
 */
export async function ratePrompt(): Promise<string | undefined> {
  const url = reviewUrl(browser.runtime.getManifest().update_url, browser.runtime.id, import.meta.env.FIREFOX);
  if (!url) return undefined;
  const { [DONE_KEY]: done, [OPENS_KEY]: opens = 0 } = await browser.storage.local.get([DONE_KEY, OPENS_KEY]);
  if (done) return undefined;
  const count = (opens as number) + 1;
  await browser.storage.local.set({ [OPENS_KEY]: count });
  return count >= RATE_AFTER ? url : undefined;
}

/** Never ask again, whether the user rated or closed the prompt. */
export async function dismissRatePrompt(): Promise<void> {
  await browser.storage.local.set({ [DONE_KEY]: true });
}
