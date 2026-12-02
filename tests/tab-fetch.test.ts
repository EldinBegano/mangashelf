import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobSpec } from '../lib/types';
import { fixture } from './helpers';

const browserMock = {
  tabs: { query: vi.fn() },
  scripting: { executeScript: vi.fn() },
};
vi.mock('wxt/browser', () => ({ browser: browserMock }));
const { resolveSpec } = await import('../lib/job-runner');
const { fetchHtmlInTab } = await import('../lib/tab-fetch');

const CHALLENGE = '<html><head><title>Just a moment...</title></head><body></body></html>';
const CHAPTER = 'https://www.manganami.com/manga/berserk/chapter-1';

function stub(url = CHAPTER): JobSpec {
  return {
    id: 'job',
    gallery: { extractor: 'manganato', site: 'manganami', series: 'Berserk', chapter: '1', sourceUrl: url, pages: [] },
    pages: [],
    names: [],
    format: 'folder',
    folder: 'mangashelf/manganami/Berserk/Ch.1',
    concurrency: 2,
    incognito: false,
    resolve: true,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('resolveSpec behind Cloudflare', () => {
  it('fetches the chapter through a tab when the direct fetch is challenged', async () => {
    const fetch = vi.fn(async () => new Response(CHALLENGE, { status: 403 }));
    vi.stubGlobal('fetch', fetch);
    const inTab = vi.fn(async () => fixture('manganato-chapter.html'));
    const resolved = await resolveSpec(stub(), inTab);
    expect(resolved.gallery.pages.length).toBeGreaterThan(0);
    expect(inTab).toHaveBeenCalledWith(CHAPTER);

    // The site is known to challenge now: the next chapter skips the direct fetch.
    await resolveSpec(stub(`${CHAPTER.slice(0, -1)}2`), inTab);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(inTab).toHaveBeenCalledTimes(2);
  });

  it('explains the check when there is no tab to fetch through', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(CHALLENGE, { status: 403 })));
    await expect(resolveSpec(stub('https://www.saiyanmanga.com/manga/x/chapter-1'))).rejects.toThrow(/Cloudflare check/);
  });
});

describe('fetchHtmlInTab', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    browserMock.tabs.query.mockReset();
    browserMock.scripting.executeScript.mockReset().mockResolvedValue([{ result: { status: 200, text: '<html>ok</html>' } }]);
  });
  afterEach(() => vi.useRealTimers());

  const settle = async <T>(p: Promise<T>) => {
    const caught = p.catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    return caught;
  };

  it('runs in the page of an open tab on the same site, the active one first', async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: 'https://example.com/', incognito: false },
      { id: 2, url: 'https://www.saiyanmanga.com/manga/x', incognito: false, active: false },
      { id: 3, url: 'https://www.saiyanmanga.com/manga/y', incognito: false, active: true },
      { id: 4, url: 'https://www.saiyanmanga.com/manga/z', incognito: true, active: true },
    ]);
    expect(await settle(fetchHtmlInTab('https://www.saiyanmanga.com/manga/x/chapter-1'))).toBe('<html>ok</html>');
    expect(browserMock.scripting.executeScript).toHaveBeenCalledWith(
      expect.objectContaining({ target: { tabId: 3 }, world: 'MAIN', args: ['https://www.saiyanmanga.com/manga/x/chapter-1'] }),
    );
  });

  it('asks to keep a tab open when there is none', async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 1, url: 'https://example.com/', incognito: false }]);
    const err = await settle(fetchHtmlInTab('https://www.saiyanmanga.com/manga/x/chapter-1'));
    expect(String(err)).toMatch(/Keep a www\.saiyanmanga\.com tab open/);
  });

  it('spaces requests out', async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 2, url: 'https://www.saiyanmanga.com/', incognito: false }]);
    await settle(Promise.resolve());
    const a = fetchHtmlInTab('https://www.saiyanmanga.com/a');
    const b = fetchHtmlInTab('https://www.saiyanmanga.com/b');
    await vi.advanceTimersByTimeAsync(0);
    expect(browserMock.scripting.executeScript).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1500);
    expect(browserMock.scripting.executeScript).toHaveBeenCalledTimes(2);
    await Promise.all([a, b]);
  });
});
