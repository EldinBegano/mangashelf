import { describe, expect, it } from 'vitest';
import { scanDocument } from '../lib/extractors';
import { asura, isLocked, unwrapAstro } from '../lib/extractors/asura';
import { chapterStub } from '../lib/extractors';
import { chapterKey } from '../lib/history';
import { folderPath } from '../lib/naming';
import { tileMoves } from '../lib/tiles';
import { htmlDocument, options, routes } from './helpers';

const ORIGIN = 'https://asurascans.com';
const CHAPTER_URL = `${ORIGIN}/comics/eleceed-ce13e3a9/chapter/12`;
const SERIES_URL = `${ORIGIN}/comics/eleceed-ce13e3a9`;

/** Astro's island prop encoding: values as [0, v], arrays as [1, [[0, v], …]]. */
function astro(v: unknown): unknown {
  if (Array.isArray(v)) return [1, v.map(astro)];
  if (v && typeof v === 'object') return [0, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, astro(x)]))];
  return [0, v];
}
const island = (props: Record<string, unknown>) => {
  const encoded = (astro(props) as [number, unknown])[1];
  return `<astro-island props='${JSON.stringify(encoded).replace(/'/g, '&#39;')}'></astro-island>`;
};

const chapterPage = htmlDocument(
  island({ other: 1 }) +
    island({
      pages: [
        { url: 'https://cdn.asurascans.com/a/1.webp' },
        { url: 'https://cdn.asurascans.com/a/2.webp', tiles: [3, 0, 1, 2], tile_cols: 2, tile_rows: 2 },
      ],
    }),
);

describe('asura', () => {
  it('unwraps Astro props', () => {
    expect(unwrapAstro(astro({ a: [1, 2], b: { c: 'x' }, d: null }))).toEqual({ a: [1, 2], b: { c: 'x' }, d: null });
  });

  it('reads a chapter page, with scrambled tiles, keyed without the random slug part', async () => {
    const { gallery } = await scanDocument(CHAPTER_URL, chapterPage, options, routes({}));
    expect(gallery).toMatchObject({
      extractor: 'asura',
      site: 'asurascans',
      series: 'Eleceed',
      chapter: '12',
      sourceUrl: `${ORIGIN}/comics/eleceed/chapter/12`,
      referer: `${ORIGIN}/`,
    });
    expect(gallery!.pages).toEqual([
      { url: 'https://cdn.asurascans.com/a/1.webp' },
      { url: 'https://cdn.asurascans.com/a/2.webp', tiles: { order: [3, 0, 1, 2], cols: 2, rows: 2 } },
    ]);
  });

  it('keeps slug endings that are words', async () => {
    const { gallery } = await scanDocument(`${ORIGIN}/comics/solo-leveling/chapter/1`, chapterPage, options, routes({}));
    expect(gallery?.series).toBe('Solo Leveling');
  });

  it('asks the API when the page embeds no pages', async () => {
    const urls: string[] = [];
    const api = async <T>(u: string): Promise<T> => {
      urls.push(u);
      return { data: { is_locked: false, chapter: { number: 12, pages: [{ url: 'https://cdn.asurascans.com/x/1.webp' }] } } } as T;
    };
    const { gallery } = await scanDocument(CHAPTER_URL, htmlDocument('<p>x</p>'), options, api);
    expect(urls).toEqual(['https://api.asurascans.com/api/series/eleceed/chapters/12']);
    expect(gallery?.pages).toEqual([{ url: 'https://cdn.asurascans.com/x/1.webp' }]);
  });

  it('says a locked chapter may be locked', async () => {
    const api = async <T>(): Promise<T> => ({ data: { is_locked: true, chapter: { number: 12, pages: [] } } }) as T;
    const { warning } = await scanDocument(CHAPTER_URL, htmlDocument('<p>x</p>'), options, api);
    expect(warning).toMatch(/locked for subscribers/);
  });

  it('lists unlocked chapters in order', async () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const doc = htmlDocument(
      island({
        chapters: [
          { number: 3, title: 'Late', early_access_until: future },
          { number: 2, title: null },
          { number: 1.5, title: 'Side', page_count: 9 },
          { number: 4, is_premium: true },
        ],
      }),
    );
    const result = await scanDocument(SERIES_URL, doc, options, routes({}));
    expect(result.series).toMatchObject({ extractor: 'asura', series: 'Eleceed' });
    expect(result.series!.chapters).toEqual([
      { chapter: '1.5', name: 'Chapter 1.5 - Side', sourceUrl: `${ORIGIN}/comics/eleceed/chapter/1.5`, pageCount: 9 },
      { chapter: '2', name: 'Chapter 2', sourceUrl: `${ORIGIN}/comics/eleceed/chapter/2` },
    ]);
  });

  it('lists chapters from the API when the page embeds none', async () => {
    const api = async <T>(u: string): Promise<T> => {
      expect(u).toBe('https://api.asurascans.com/api/series/eleceed/chapters');
      return { data: [{ number: 2 }, { number: 1 }] } as T;
    };
    const result = await scanDocument(SERIES_URL, htmlDocument('<p>x</p>'), options, api);
    expect(result.series?.chapters.map((c) => c.chapter)).toEqual(['1', '2']);
  });

  it('resolves a listed chapter from the API, named like its own page', async () => {
    const listing = { extractor: 'asura', site: 'asurascans', series: 'Eleceed', sourceUrl: SERIES_URL, referer: `${ORIGIN}/`, chapters: [] };
    const stub = chapterStub(listing, { chapter: '12', sourceUrl: `${ORIGIN}/comics/eleceed/chapter/12` });
    const api = async <T>(u: string): Promise<T> => {
      expect(u).toBe('https://api.asurascans.com/api/series/eleceed/chapters/12');
      return {
        data: { chapter: { number: 12, pages: [{ url: 'https://cdn.asurascans.com/a/1.webp', tiles: [1, 0], tile_cols: 2, tile_rows: 1 }] } },
      } as T;
    };
    const resolved = await asura.resolve!(stub, { fetchJson: api, fetchDocument: () => Promise.reject(new Error('unused')) });
    expect(resolved.pages).toEqual([{ url: 'https://cdn.asurascans.com/a/1.webp', tiles: { order: [1, 0], cols: 2, rows: 1 } }]);
    const { gallery: direct } = await scanDocument(CHAPTER_URL, chapterPage, options, routes({}));
    expect(chapterKey(resolved)).toBe(chapterKey(direct!));
    expect(folderPath('m', '{site}/{series}/{chapter}', resolved)).toBe(folderPath('m', '{site}/{series}/{chapter}', direct!));
  });

  it('treats premium and early-access chapters as locked', () => {
    expect(isLocked({ is_premium: true })).toBe(true);
    expect(isLocked({ early_access_until: '2026-01-02T00:00:00Z' }, Date.parse('2026-01-01'))).toBe(true);
    expect(isLocked({ early_access_until: '2026-01-02T00:00:00Z' }, Date.parse('2026-01-03'))).toBe(false);
    expect(isLocked({})).toBe(false);
  });
});

describe('tileMoves', () => {
  it('moves tile i to grid position order[i], dropping edge leftovers', () => {
    const moves = tileMoves(201, 100, { order: [3, 0, 1, 2], cols: 2, rows: 2 });
    expect(moves).toEqual([
      { sx: 0, sy: 0, dx: 100, dy: 50, w: 100, h: 50 },
      { sx: 100, sy: 0, dx: 0, dy: 0, w: 100, h: 50 },
      { sx: 0, sy: 50, dx: 100, dy: 0, w: 100, h: 50 },
      { sx: 100, sy: 50, dx: 0, dy: 50, w: 100, h: 50 },
    ]);
  });
});
