import { describe, expect, it, vi } from 'vitest';
import { chapterStub, fetchDocument, pickSeriesExtractor, scanDocument } from '../lib/extractors';
import { mangadex, pickLanguage, sortChapters } from '../lib/extractors/mangadex';
import { manganato } from '../lib/extractors/manganato';
import { chapterKey } from '../lib/history';
import { folderPath } from '../lib/naming';
import type { SeriesListing } from '../lib/types';
import { fixture, htmlDocument, options, routes } from './helpers';

const MANGA_ID = 'c86edee1-807b-4e17-b524-291ac7c2f650';
const TITLE_URL = `https://mangadex.org/title/${MANGA_ID}/lost-man`;
const SERIES_URL = 'https://www.manganami.com/manga/berserk';
const empty = () => htmlDocument('<html><body></body></html>');

async function scanSeries(...args: Parameters<typeof scanDocument>): Promise<SeriesListing> {
  const result = await scanDocument(...args);
  if (!result.series) throw new Error(`Expected a series listing, got ${result.warning ?? 'a chapter'}`);
  return result.series;
}

const feedChapter = (id: string, chapter: string | null, patch: Record<string, unknown> = {}) => ({
  id,
  attributes: { volume: '1', chapter, title: null, translatedLanguage: 'en', externalUrl: null, pages: 20, ...patch },
  relationships: [{ id: 'g', type: 'scanlation_group', attributes: { name: 'Example Scans' } }],
});

/** fetchJson stub for a MangaDex title: one manga, a feed served in pages of `pageSize`. */
function mangadexApi(chapters: ReturnType<typeof feedChapter>[], languages = ['en', 'fr']) {
  const calls: string[] = [];
  const fetchJson = async <T>(url: string): Promise<T> => {
    calls.push(url);
    if (url.includes('/feed?')) {
      const offset = Number(new URL(url).searchParams.get('offset'));
      return { data: chapters.slice(offset, offset + 500), total: chapters.length } as T;
    }
    if (url.endsWith(`/manga/${MANGA_ID}`)) {
      return {
        data: {
          attributes: { title: { en: 'Lost Man' }, originalLanguage: 'ja', availableTranslatedLanguages: languages },
          relationships: [],
        },
      } as T;
    }
    throw new Error(`HTTP 404 for ${url}`);
  };
  return { fetchJson, calls };
}

describe('series pages', () => {
  it.each([
    [TITLE_URL, 'mangadex'],
    [`https://mangadex.org/title/${MANGA_ID}`, 'mangadex'],
    [SERIES_URL, 'manganato'],
    ['https://www.manganato.gg/manga/the-lazy-aristocrat/', 'manganato'],
    ['https://www.saiyanmanga.com/manga/goblin-corporation', 'manganato'],
    ['https://www.manganami.com/manga/berserk/chapter-164', undefined],
    ['https://mangadex.org/chapter/aacc7c69-798c-4e0c-a237-87e8b9d264e6/1', undefined],
    ['https://example.com/manga/berserk', undefined],
  ])('%s → %s', (url, id) => {
    expect(pickSeriesExtractor(new URL(url))?.id).toBe(id);
  });
});

describe('mangadex series', () => {
  it('lists the chapters of one language in reading order', async () => {
    const { fetchJson, calls } = mangadexApi([
      feedChapter('c2', '2'),
      feedChapter('c10', '10'),
      feedChapter('c1b', '1', { title: 'Start' }),
      feedChapter('ext', '3', { externalUrl: 'https://example.com/3' }),
      feedChapter('gone', '4', { isUnavailable: true }),
      feedChapter('one', null),
    ]);
    const series = await scanSeries(TITLE_URL, empty(), options, fetchJson);
    expect(series).toMatchObject({ extractor: 'mangadex', series: 'Lost Man', language: 'en', languages: ['en', 'fr'], originalLanguage: 'ja' });
    expect(series.chapters.map((c) => c.chapter)).toEqual(['1', '2', '10', undefined]);
    expect(series.chapters[0]).toMatchObject({
      title: 'Start',
      groups: ['Example Scans'],
      pageCount: 20,
      sourceUrl: 'https://mangadex.org/chapter/c1b',
      refresh: { chapterId: 'c1b', quality: 'data' },
    });
    expect(calls.find((u) => u.includes('/feed?'))).toContain('translatedLanguage[]=en');
  });

  it('pages through long feeds', async () => {
    const many = Array.from({ length: 1200 }, (_, i) => feedChapter(`c${i}`, String(i + 1)));
    const { fetchJson, calls } = mangadexApi(many);
    const series = await scanSeries(TITLE_URL, empty(), options, fetchJson);
    expect(series.chapters).toHaveLength(1200);
    expect(calls.filter((u) => u.includes('/feed?')).map((u) => new URL(u).searchParams.get('offset'))).toEqual(['0', '500', '1000']);
  });

  it('lists the language asked for', async () => {
    const { calls, fetchJson } = mangadexApi([], ['en', 'fr']);
    const series = await scanSeries(TITLE_URL, empty(), { ...options, seriesLanguage: 'fr' }, fetchJson);
    expect(series.language).toBe('fr');
    expect(calls.find((u) => u.includes('/feed?'))).toContain('translatedLanguage[]=fr');
  });

  it('falls back to the page images when the API fails', async () => {
    const result = await scanDocument(TITLE_URL, empty(), options, routes({}));
    expect(result.series).toBeUndefined();
    expect(result.warning).toMatch(/^mangadex: /);
  });

  it('resolves a listed chapter into the same gallery as its chapter page', async () => {
    const fetchJson = routes({
      '/chapter/': 'mangadex-chapter.json',
      '/at-home/server/': 'mangadex-at-home.json',
      '/manga/': 'mangadex-manga.json',
    });
    const chapterId = 'aacc7c69-798c-4e0c-a237-87e8b9d264e6';
    const url = `https://mangadex.org/chapter/${chapterId}`;
    const listing: SeriesListing = { extractor: 'mangadex', site: 'mangadex', series: 'Lost Man', sourceUrl: TITLE_URL, chapters: [] };
    const stub = chapterStub(listing, { chapter: '123', volume: '13', sourceUrl: url, refresh: { chapterId, quality: 'data' } });
    const resolved = await mangadex.resolve!(stub, { fetchJson, fetchDocument: () => Promise.reject(new Error('unused')) });
    const direct = await mangadex.extract({ url: new URL(url), document: empty(), options, fetchJson });
    expect(resolved).toEqual(direct);
    expect(chapterKey(stub)).toBe(chapterKey(direct));
  });
});

describe('manganato series', () => {
  const page = htmlDocument(`
    <h1>Berserk</h1>
    <div class="chapter-list">
      <a href="/manga/berserk/chapter-2">Chapter 2: The Brand</a>
      <a href="https://www.manganami.com/manga/berserk/chapter-10.5">Chapter 10.5</a>
      <a href="/manga/berserk/chapter-1">Chapter 1</a>
      <a href="/manga/berserk/chapter-1#comments">Comments</a>
    </div>
    <a href="/manga/berserk/chapter-1">Read first</a>
    <a href="/manga/other/chapter-1">Other series</a>
    <a href="https://evil.example/manga/berserk/chapter-3">Mirror</a>`);

  it('lists links to the chapters of this series, once each, in order', async () => {
    const series = await scanSeries(SERIES_URL, page, options, routes({}));
    expect(series).toMatchObject({ extractor: 'manganato', site: 'manganami', series: 'Berserk', referer: 'https://www.manganami.com/' });
    expect(series.chapters).toEqual([
      { chapter: '1', name: 'Chapter 1', sourceUrl: 'https://www.manganami.com/manga/berserk/chapter-1' },
      { chapter: '2', name: 'Chapter 2: The Brand', sourceUrl: 'https://www.manganami.com/manga/berserk/chapter-2' },
      { chapter: '10.5', name: 'Chapter 10.5', sourceUrl: 'https://www.manganami.com/manga/berserk/chapter-10.5' },
    ]);
  });

  it('prefers the chapter API', async () => {
    const api = async <T>(url: string): Promise<T> => {
      expect(url).toBe('https://www.saiyanmanga.com/api/manga/goblin-corporation/chapters?limit=-1');
      return {
        success: true,
        data: {
          chapters: [
            { chapter_name: 'Chapter 2', chapter_slug: 'chapter-2', chapter_num: 2 },
            { chapter_name: 'Chapter 1.5: Extra', chapter_slug: 'chapter-1-5', chapter_num: 1.5 },
            { chapter_name: 'Broken', chapter_slug: null, chapter_num: 3 },
          ],
        },
      } as T;
    };
    const series = await scanSeries('https://www.saiyanmanga.com/manga/goblin-corporation', empty(), options, api);
    expect(series).toMatchObject({ site: 'saiyanmanga', series: 'Goblin Corporation' });
    expect(series.chapters).toEqual([
      { chapter: '1.5', name: 'Chapter 1.5: Extra', sourceUrl: 'https://www.saiyanmanga.com/manga/goblin-corporation/chapter-1-5' },
      { chapter: '2', name: 'Chapter 2', sourceUrl: 'https://www.saiyanmanga.com/manga/goblin-corporation/chapter-2' },
    ]);
  });

  it('falls back to the page images without chapter links', async () => {
    const result = await scanDocument(SERIES_URL, empty(), options, routes({}));
    expect(result.warning).toMatch(/No chapters found/);
  });

  it('resolves a chapter from its fetched page, named like a chapter-page download', async () => {
    const series = await scanSeries(SERIES_URL, page, options, routes({}));
    const stub = chapterStub(series, series.chapters[0]!);
    const fetched = htmlDocument(fixture('manganato-chapter.html'));
    const resolved = await manganato.resolve!(stub, { fetchJson: routes({}), fetchDocument: async () => fetched });
    expect(resolved.pages.length).toBeGreaterThan(0);
    const template = '{site}/{series}/{chapter}';
    expect(folderPath('m', template, stub)).toBe(folderPath('m', template, resolved));
    expect(chapterKey(stub)).toBe(chapterKey(resolved));
  });
});

describe('fetchDocument', () => {
  it('rejects a Cloudflare check page', async () => {
    vi.stubGlobal('fetch', async () => new Response('<title>Just a moment...</title>', { status: 403 }));
    await expect(fetchDocument('https://example.com/a')).rejects.toThrow(/Cloudflare check/);
    vi.unstubAllGlobals();
  });
});

describe('helpers', () => {
  it('sorts by chapter, then volume, unnumbered last', () => {
    const sorted = sortChapters([{ chapter: '2' }, { chapter: undefined }, { chapter: '1', volume: '2' }, { chapter: '1', volume: '1' }]);
    expect(sorted).toEqual([{ chapter: '1', volume: '1' }, { chapter: '1', volume: '2' }, { chapter: '2' }, { chapter: undefined }]);
  });

  it('picks the wanted language, else English, else the first', () => {
    expect(pickLanguage(['en', 'fr'], 'fr')).toBe('fr');
    expect(pickLanguage(['en', 'fr'], 'de')).toBe('en');
    expect(pickLanguage(['fr', 'pt-br'])).toBe('fr');
    expect(pickLanguage([])).toBeUndefined();
  });
});

describe('mangabox reader layouts', () => {
  const URL_ = 'https://www.saiyanmanga.com/manga/goblin-corporation/chapter-3';

  it('reads the modern data-page reader', async () => {
    const doc = htmlDocument(`<div data-page="1"><img src="https://img-r1.2xstorage.com/a/1.webp"></div>
      <div data-page="2"><img data-src="https://img-r1.2xstorage.com/a/2.webp" src="/placeholder.gif"></div>
      <img src="https://img-r1.2xstorage.com/thumb/cover.webp">`);
    const gallery = await manganato.extract({ url: new URL(URL_), document: doc, options, fetchJson: routes({}) });
    expect(gallery.pages.map((p) => p.url)).toEqual(['https://img-r1.2xstorage.com/a/1.webp', 'https://img-r1.2xstorage.com/a/2.webp']);
    expect(gallery).toMatchObject({ site: 'saiyanmanga', series: 'Goblin Corporation', chapter: '3', referer: 'https://www.saiyanmanga.com/' });
  });

  it('builds pages from the reader script, other CDNs as fallbacks', async () => {
    const doc = htmlDocument(`<script>var cdns = ["https:\\/\\/img-r1.2xstorage.com\\/"]; var backupImage = ["https://storage.waitst.com/"];
      var chapterImages = ["/x/1.webp", "x/2.webp"];</script>`);
    const gallery = await manganato.extract({ url: new URL(URL_), document: doc, options, fetchJson: routes({}) });
    expect(gallery.pages).toEqual([
      { url: 'https://img-r1.2xstorage.com/x/1.webp', fallbacks: ['https://storage.waitst.com/x/1.webp'] },
      { url: 'https://img-r1.2xstorage.com/x/2.webp', fallbacks: ['https://storage.waitst.com/x/2.webp'] },
    ]);
  });
});
