import type { ChapterRef, ExtractCtx, Extractor, Gallery, GalleryPage } from '../types';
import { sortChapters } from './mangadex';
import { titleCase } from './manganato';

/**
 * Asura Scans; asuracomic.net redirects to asurascans.com. Chapter pages sit behind a Cloudflare
 * check even for fetches from the site itself, but the site's API doesn't, and it serves free
 * chapters without a login. Series pages embed their chapter list (Astro island props).
 */
const API = 'https://api.asurascans.com/api';
const HOSTS = ['asurascans.com', 'asuracomic.net'];
const CHAPTER_PATH = /^\/comics\/([^/]+)\/chapter\/(\d+(?:\.\d+)?)/;
const SERIES_PATH = /^\/comics\/([^/]+)\/?$/;
/**
 * Series slugs end in a random part that the site changes from time to time
 * ("eleceed-ce13e3a9"). Hex with at least one digit, so "solo-leveling" keeps its "-leveling".
 */
const RANDOM_SUFFIX = /-(?=[a-f]*\d)[0-9a-f]{8}$/;

const isHost = (url: URL) => HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
const stableSlug = (slug: string) => slug.replace(RANDOM_SUFFIX, '');

/**
 * Chapter URL without the random part: the same chapter keeps one history entry, and the
 * API takes the slug without it too.
 */
const chapterUrl = (origin: string, slug: string, n: string) => `${origin}/comics/${stableSlug(slug)}/chapter/${n}`;

/**
 * Astro serializes island props as `[type, value]` pairs (arrays as `[1, [[0, x], …]]`).
 * Unwrapped the same way Mihon's Asura source does.
 */
export function unwrapAstro(v: unknown): unknown {
  if (Array.isArray(v)) {
    if (v.length === 0) return null;
    if (v.length === 1 && Number.isInteger(v[0])) return null;
    if (v.length === 2 && Number.isInteger(v[0])) return unwrapAstro(v[1]);
    return v.map(unwrapAstro);
  }
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unwrapAstro(x)]));
  return v;
}

/** The props of the first Astro island that has this key. */
export function astroProp<T>(document: Document, key: string): T | undefined {
  for (const el of document.querySelectorAll(`[props*='"${key}"']`)) {
    try {
      const props = unwrapAstro(JSON.parse(el.getAttribute('props')!)) as Record<string, unknown> | null;
      if (props && key in props) return props as T;
    } catch {
      // Not JSON; try the next island.
    }
  }
  return undefined;
}

interface PageProp {
  url?: string;
  width?: number | null;
  height?: number | null;
  tiles?: number[] | null;
  tile_cols?: number | null;
  tile_rows?: number | null;
}

interface ChapterProp {
  number?: number | string;
  title?: string | null;
  page_count?: number | null;
  is_premium?: boolean;
  is_locked?: boolean;
  early_access_until?: string | null;
}

interface ChapterApi {
  data?: { is_locked?: boolean; chapter?: ChapterProp & { pages?: PageProp[] } };
}

/** A chapter's pages from the API; throws when it is locked for subscribers. */
async function apiPages(slug: string, n: string, fetchJson: ExtractCtx['fetchJson']): Promise<GalleryPage[]> {
  const { data } = await fetchJson<ChapterApi>(`${API}/series/${stableSlug(slug)}/chapters/${n}`);
  const pages = (data?.chapter?.pages ?? []).flatMap(toPage);
  if (data?.is_locked || (data?.chapter && isLocked(data.chapter)) || pages.length === 0) {
    throw new Error('No pages in this chapter. It may be locked for subscribers.');
  }
  return pages;
}

function chapterRefs(origin: string, slug: string, list: ChapterProp[]): ChapterRef[] {
  return list.flatMap((c) => {
    if (c.number == null || isLocked(c)) return [];
    const n = String(c.number);
    return [
      {
        chapter: n,
        name: c.title ? `Chapter ${n} - ${c.title}` : `Chapter ${n}`,
        sourceUrl: chapterUrl(origin, slug, n),
        ...(c.page_count ? { pageCount: c.page_count } : {}),
      },
    ];
  });
}

/** Chapter URL parts, from a page URL or a stub's canonical source URL. */
function chapterParts(url: URL): { slug: string; n: string } {
  const [, slug = '', n = ''] = CHAPTER_PATH.exec(url.pathname) ?? [];
  if (!slug || !n) throw new Error(`Not an Asura Scans chapter URL: ${url.href}`);
  return { slug, n };
}

function toPage(p: PageProp): GalleryPage[] {
  if (!p.url) return [];
  const page: GalleryPage = { url: p.url };
  if (p.width) page.width = p.width;
  if (p.height) page.height = p.height;
  if (p.tiles?.length) page.tiles = { order: p.tiles, cols: p.tile_cols ?? 4, rows: p.tile_rows ?? 5 };
  return [page];
}

/** Premium, or in early access: only subscribers get its pages. */
export function isLocked(c: ChapterProp, now = Date.now()): boolean {
  if (c.is_premium || c.is_locked) return true;
  const until = c.early_access_until ? Date.parse(c.early_access_until) : NaN;
  return Number.isFinite(until) && until > now;
}

export const asura: Extractor = {
  id: 'asura',
  matches: (url) => isHost(url) && CHAPTER_PATH.test(url.pathname),
  /** The pages the open chapter embeds, else the API's. */
  async extract({ url, document, fetchJson }): Promise<Gallery> {
    const { slug, n } = chapterParts(url);
    let pages = (astroProp<{ pages?: PageProp[] }>(document, 'pages')?.pages ?? []).flatMap(toPage);
    if (pages.length === 0) pages = await apiPages(slug, n, fetchJson);
    return {
      extractor: 'asura',
      site: 'asurascans',
      series: titleCase(stableSlug(slug)),
      chapter: n,
      sourceUrl: chapterUrl(url.origin, slug, n),
      referer: `${url.origin}/`,
      pages,
    };
  },
  matchesSeries: (url) => isHost(url) && SERIES_PATH.test(url.pathname),
  /** The chapter list the page embeds, else the API's; locked chapters are left out. */
  async listChapters({ url, document, fetchJson }) {
    const [, slug = ''] = SERIES_PATH.exec(url.pathname)!;
    const list =
      astroProp<{ chapters?: ChapterProp[] }>(document, 'chapters')?.chapters ??
      (await fetchJson<{ data?: ChapterProp[] }>(`${API}/series/${stableSlug(slug)}/chapters`)).data;
    if (!list) throw new Error('No chapter list found; the series page layout may have changed');
    return {
      extractor: 'asura',
      site: 'asurascans',
      series: titleCase(stableSlug(slug)),
      sourceUrl: url.href,
      referer: `${url.origin}/`,
      chapters: sortChapters(chapterRefs(url.origin, slug, list)),
    };
  },
  /** From the API: the chapter page itself would hit the Cloudflare check. */
  async resolve(stub, { fetchJson }) {
    const url = new URL(stub.sourceUrl);
    const { slug, n } = chapterParts(url);
    return { ...stub, sourceUrl: chapterUrl(url.origin, slug, n), pages: await apiPages(slug, n, fetchJson) };
  },
};
