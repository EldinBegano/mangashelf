import { describe, expect, it, vi } from 'vitest';
import { reviewUrl } from '../lib/rate-prompt';

vi.mock('wxt/browser', () => ({ browser: {} }));

describe('reviewUrl', () => {
  it('links AMO from the AMO build, which has no update_url', () => {
    expect(reviewUrl(undefined, 'mangashelf@eldinbegano', true)).toBe(
      'https://addons.mozilla.org/firefox/addon/mangashelf/reviews/',
    );
  });

  it('skips the GitHub Firefox build', () => {
    expect(reviewUrl('https://github.com/x/updates.json', 'mangashelf@eldinbegano', true)).toBeUndefined();
  });

  it('links the Chrome Web Store from store installs', () => {
    expect(reviewUrl('https://clients2.google.com/service/update2/crx', 'abc', false)).toBe(
      'https://chromewebstore.google.com/detail/abc/reviews',
    );
  });

  it('skips unpacked Chrome copies', () => {
    expect(reviewUrl(undefined, 'abc', false)).toBeUndefined();
  });
});

describe('ratePrompt', () => {
  it('asks from the 5th popup open until dismissed', async () => {
    vi.resetModules();
    const data: Record<string, unknown> = {};
    vi.doMock('wxt/browser', () => ({
      browser: {
        runtime: { id: 'abc', getManifest: () => ({ update_url: 'https://clients2.google.com/service/update2/crx' }) },
        storage: {
          local: {
            get: async (keys: string[]) => Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]])),
            set: async (items: Record<string, unknown>) => void Object.assign(data, items),
          },
        },
      },
    }));
    const { ratePrompt, dismissRatePrompt } = await import('../lib/rate-prompt');
    for (let i = 1; i < 5; i++) expect(await ratePrompt()).toBeUndefined();
    expect(await ratePrompt()).toBe('https://chromewebstore.google.com/detail/abc/reviews');
    expect(await ratePrompt()).toBeDefined();
    await dismissRatePrompt();
    expect(await ratePrompt()).toBeUndefined();
  });
});
