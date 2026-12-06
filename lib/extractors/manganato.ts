import type { ChapterRef, ExtractCtx, Extractor, GalleryPage } from '../types';
import { collectImages, findReaderImages, stripCandidates } from './generic';
import { sortChapters } from './mangadex';

/**
 * Manganato / Mangakakalot family ("MangaBox"); the sites share a template, image hosts
 * (2xstorage.com and others) and a chapter API. saiyanmanga.com is Manganato's current home.
 */
const HOSTS = [
  'saiyanmanga.com',
  'natomanga.com',
  'natumanga.com',
  'manganato.gg',
  'nelomanga.net',
  'manganami.com',
  'kakamanga.com',
  'mangakakalot.gg',
];
/** `/manga/<slug>/chapter-<n>`; the chapter slug can carry more after the number. */
const CHAPTER_PATH = /^\/manga\/([^/]+)\/(chapter-[^/?#]+)/;
const CHAPTER_NUMBER = /^chapter-(\d+(?:[.-]\d+)?)/;
const SERIES_PATH = /^\/manga\/([^/]+)\/?$/;

const isHost = (url: URL) => HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
export const siteName = (url: URL) => url.hostname.replace(/^www\./, '').replace(/\.[a-z]+$/, '');
const chapterNumber = (chapterSlug: string) => CHAPTER_NUMBER.exec(chapterSlug)?.[1]?.replace('-', '.');

export function titleCase(slug: string): string {
  return decodeURIComponent(slug)
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

interface ChapterApi {
  success?: boolean;
  data?: { chapters?: Array<{ chapter_name?: string | null; chapter_slug?: string | null; chapter_num?: number | null }> };
}

/** `name = ["a", "b\/c"]` in a script, as strings without quotes or a trailing slash. */
function scriptArray(text: string, name: string): string[] {
  const match = new RegExp(`${name}\\s*=\\s*\\[([^\\]]+)\\]`).exec(text);
  return (match?.[1] ?? '')
    .split(',')
    .map((s) => s.trim().replace(/^["']|["']$/g, '').replace(/\\\//g, '/').replace(/\/+$/, ''))
    .filter(Boolean);
}

/**
 * Pages the reader script lists as paths, served from any of its CDNs (`cdns`, then
 * `backupImage`). The first CDN is the URL; the others are fallbacks.
 */
export function pagesFromScript(document: Document): GalleryPage[] {
  const text = [...document.querySelectorAll('script')]
    .map((s) => s.textContent ?? '')
    .filter((t) => /cdns\s*=/.test(t))
    .join('\n');
  const cdns = [...scriptArray(text, 'cdns'), ...scriptArray(text, 'backupImage')].flatMap((c) => {
    try {
      return [new URL(c).origin];
    } catch {
      return [];
    }
  });
  if (cdns.length === 0) return [];
  return scriptArray(text, 'chapterImages').map((path) => {
    const [url, ...fallbacks] = [...new Set(cdns)].map((cdn) => `${cdn}/${path.replace(/^\/+/, '')}`);
    return { url: url!, fallbacks };
  });
}

/** The chapter's pages, trying each reader layout these sites have used. */
function readerPages(document: Document, base: string, minSize: number): GalleryPage[] {
  // Inside a known reader every image is a page, however narrow.
  const inside = (selector: string) => {
    const els = new Set(document.querySelectorAll(selector));
    return els.size ? stripCandidates(collectImages(document, base, 0, true).filter((c) => els.has(c.el))) : [];
  };
  const modern = inside('div[data-page] > img');
  if (modern.length) return modern;
  const scripted = pagesFromScript(document);
  if (scripted.length) return scripted;
  const legacy = inside('.container-chapter-reader img');
  if (legacy.length) return legacy;
  return stripCandidates(findReaderImages(document, base, minSize));
}

/** Chapters from the site's own API, which every mirror has. */
async function apiChapters(url: URL, slug: string, fetchJson: ExtractCtx['fetchJson']): Promise<ChapterRef[]> {
  const res = await fetchJson<ChapterApi>(`${url.origin}/api/manga/${slug}/chapters?limit=-1`);
  return (res.data?.chapters ?? []).flatMap((c) => {
    if (!c.chapter_slug) return [];
    const chapter = chapterNumber(c.chapter_slug) ?? (c.chapter_num != null ? String(c.chapter_num) : undefined);
    return [{ chapter, name: c.chapter_name ?? undefined, sourceUrl: `${url.origin}/manga/${slug}/${c.chapter_slug}` }];
  });
}

/** Every link on the page to a chapter of this series; doesn't depend on the list's markup. */
function linkedChapters(url: URL, slug: string, document: Document): ChapterRef[] {
  const byUrl = new Map<string, ChapterRef>();
  for (const a of document.querySelectorAll('a[href]')) {
    let link: URL;
    try {
      link = new URL(a.getAttribute('href')!, url.href);
    } catch {
      continue;
    }
    const match = CHAPTER_PATH.exec(link.pathname);
    if (!match || match[1] !== slug || link.origin !== url.origin) continue;
    link.hash = '';
    link.search = '';
    const href = link.href.replace(/\/+$/, '');
    if (byUrl.has(href)) continue;
    // The chapter page has no title, so neither does the stub: both get the same folder name.
    const name = a.textContent?.replace(/\s+/g, ' ').trim() || undefined;
    byUrl.set(href, { chapter: chapterNumber(match[2]!), name, sourceUrl: href });
  }
  return [...byUrl.values()];
}

export const manganato: Extractor = {
  id: 'manganato',
  matches: (url) => isHost(url) && CHAPTER_PATH.test(url.pathname),
  async extract({ url, document, options }) {
    const [, slug = '', chapterSlug = ''] = CHAPTER_PATH.exec(url.pathname)!;
    const pages = readerPages(document, url.href, options.minSize);
    if (pages.length === 0) throw new Error('No chapter images found; the reader layout may have changed');
    return {
      extractor: 'manganato',
      site: siteName(url),
      series: titleCase(slug),
      chapter: chapterNumber(chapterSlug),
      sourceUrl: url.href,
      // The image hosts answer 403 without a Referer from one of these sites.
      referer: `${url.origin}/`,
      pages,
    };
  },
  matchesSeries: (url) => isHost(url) && SERIES_PATH.test(url.pathname),
  /** The site's chapter API, or the chapter links on the page when that fails. */
  async listChapters({ url, document, fetchJson }) {
    const [, slug = ''] = SERIES_PATH.exec(url.pathname)!;
    let chapters = await apiChapters(url, slug, fetchJson).catch(() => [] as ChapterRef[]);
    if (chapters.length === 0) chapters = linkedChapters(url, slug, document);
    if (chapters.length === 0) throw new Error('No chapters found; the series page layout may have changed');
    return {
      extractor: 'manganato',
      site: siteName(url),
      series: titleCase(slug),
      sourceUrl: url.href,
      referer: `${url.origin}/`,
      chapters: sortChapters(chapters),
    };
  },
  async resolve(stub, { fetchDocument }) {
    const url = new URL(stub.sourceUrl);
    const document = await fetchDocument(url.href);
    // Nothing is rendered in a fetched page, so sizes are unknown; don't drop images by size.
    return manganato.extract({
      url,
      document,
      options: { minSize: 0, mangadexQuality: 'data' },
      fetchJson: () => Promise.reject(new Error('Not used by this extractor')),
    });
  },
};
