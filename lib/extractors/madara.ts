import type { ChapterRef, Extractor, Gallery, GalleryPage } from '../types';
import { collectImages, stripCandidates } from './generic';
import { sortChapters } from './mangadex';
import { siteName } from './manganato';
import { pageMeta, splitChapter } from './page-meta';

/**
 * Sites on Madara, the WordPress manga theme (mangaread.org and hundreds more). Chapter pages
 * put every page image in `.reading-content`, some list them in `chapter_preloaded_images`.
 * Detected by the theme's markup, on any host.
 */

const CHAPTER_SLUG = /chapter-(\d+(?:[.-]\d+)?)/i;
const PRELOADED = /chapter_preloaded_images\s*=\s*(\[[\s\S]*?\])/;
const NOT_USED = () => Promise.reject(new Error('Not used by this extractor'));

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() || undefined;
const numberFrom = (s: string | undefined) => (s ? CHAPTER_SLUG.exec(s)?.[1]?.replace('-', '.') : undefined);

const isMadara = (doc: Document) =>
  doc.body?.className.includes('wp-manga') === true || doc.querySelector('[class*="wp-manga"], #wp-manga-current-chap') !== null;

const isChapter = (doc: Document) =>
  doc.querySelector('#wp-manga-current-chap, .wp-manga-chapter-img') !== null ||
  (isMadara(doc) && doc.querySelector('.reading-content') !== null);

/** Pages the theme preloads from a script array (the "load images by list" option). */
function preloadedPages(doc: Document, base: string): GalleryPage[] {
  for (const script of doc.querySelectorAll('script:not([src])')) {
    const match = PRELOADED.exec(script.textContent ?? '');
    if (!match) continue;
    try {
      return (JSON.parse(match[1]!) as unknown[]).flatMap((src) => {
        if (typeof src !== 'string' || !src.trim()) return [];
        return [{ url: new URL(src.trim(), base).href }];
      });
    } catch {
      return [];
    }
  }
  return [];
}

/** The chapter's page images, in reading order. */
export function madaraPages(doc: Document, base: string): GalleryPage[] {
  const preloaded = preloadedPages(doc, base);
  if (preloaded.length) return preloaded;
  const reader = doc.querySelector('.reading-content');
  if (!reader) return [];
  // Inside the reader every image is a page, however narrow.
  return stripCandidates(collectImages(doc, base, 0, true).filter((c) => reader.contains(c.el)));
}

/** "Home › Manga › One Piece › Chapter 1100": the last linked crumb is the series. */
function seriesLink(doc: Document): HTMLAnchorElement | undefined {
  const links = doc.querySelectorAll<HTMLAnchorElement>('.c-breadcrumb .breadcrumb li a[href], ol.breadcrumb li a[href]');
  return links.length > 1 ? links[links.length - 1] : undefined;
}

function chapterLinks(doc: Document, base: string): ChapterRef[] {
  const byUrl = new Map<string, ChapterRef>();
  for (const a of doc.querySelectorAll('li.wp-manga-chapter a[href]')) {
    let link: URL;
    try {
      link = new URL(a.getAttribute('href')!, base);
    } catch {
      continue;
    }
    link.hash = '';
    // Some sites append "?style=list" to make the reader show every page.
    link.searchParams.delete('style');
    if (byUrl.has(link.href)) continue;
    const name = text(a);
    byUrl.set(link.href, { chapter: (name && splitChapter(name)?.chapter) ?? numberFrom(link.pathname), name, sourceUrl: link.href });
  }
  return [...byUrl.values()];
}

/**
 * Newer Madara versions load the chapter list after the page: `POST <series>/ajax/chapters/`,
 * or `admin-ajax.php` with the series' post id on older ones.
 */
async function fetchChapterList(url: URL, doc: Document): Promise<Document | undefined> {
  const holder = doc.querySelector('#manga-chapters-holder');
  if (!holder) return undefined;
  const series = url.href.split(/[?#]/)[0]!.replace(/\/?$/, '/');
  const id = holder.getAttribute('data-id');
  const attempts: Array<[string, RequestInit]> = [[`${series}ajax/chapters/`, { method: 'POST' }]];
  if (id) {
    attempts.push([
      `${url.origin}/wp-admin/admin-ajax.php`,
      { method: 'POST', body: new URLSearchParams({ action: 'manga_get_chapters', manga: id }) },
    ]);
  }
  for (const [endpoint, init] of attempts) {
    try {
      const res = await fetch(endpoint, { ...init, credentials: 'include' });
      if (res.ok) return new DOMParser().parseFromString(await res.text(), 'text/html');
    } catch {
      // Try the next endpoint.
    }
  }
  return undefined;
}

export const madara: Extractor = {
  id: 'madara',
  matches: (_url, doc) => !!doc && isChapter(doc),
  async extract({ url, document }): Promise<Gallery> {
    const pages = madaraPages(document, url.href);
    if (pages.length === 0) {
      throw new Error(
        document.querySelector('#chapter-protector-data')
          ? 'This chapter is encrypted by the site'
          : 'No chapter images found; it may be a text chapter or the reader layout changed',
      );
    }
    const fromPage = pageMeta(document, url);
    const current = (document.querySelector('#wp-manga-current-chap') as HTMLInputElement | null)?.getAttribute('value') ?? undefined;
    const heading = text(document.querySelector('#chapter-heading'));
    return {
      extractor: 'madara',
      site: siteName(url),
      series: text(seriesLink(document)) ?? (heading && splitChapter(heading)?.series) ?? fromPage.series,
      chapter: numberFrom(current) ?? (heading && splitChapter(heading)?.chapter) ?? numberFrom(url.pathname) ?? fromPage.chapter,
      sourceUrl: url.href,
      referer: `${url.origin}/`,
      pages,
    };
  },
  matchesSeries: (_url, doc) =>
    !!doc && isMadara(doc) && !isChapter(doc) && doc.querySelector('li.wp-manga-chapter, #manga-chapters-holder') !== null,
  async listChapters({ url, document }) {
    let chapters = chapterLinks(document, url.href);
    if (chapters.length === 0) {
      const loaded = await fetchChapterList(url, document);
      if (loaded) chapters = chapterLinks(loaded, url.href);
    }
    if (chapters.length === 0) throw new Error('No chapters found; the series page layout may have changed');
    return {
      extractor: 'madara',
      site: siteName(url),
      series: text(document.querySelector('.post-title h1, .post-title h3')) ?? pageMeta(document, url).series,
      sourceUrl: url.href,
      referer: `${url.origin}/`,
      chapters: sortChapters(chapters),
    };
  },
  async resolve(stub, { fetchDocument }) {
    const url = new URL(stub.sourceUrl);
    // Sites set to one page per screen show every page with ?style=list.
    const list = new URL(url);
    list.searchParams.set('style', 'list');
    const gallery = await madara.extract({
      url,
      document: await fetchDocument(list.href),
      options: { minSize: 0, mangadexQuality: 'data' },
      fetchJson: NOT_USED,
    });
    // Keep the listing's series name, so every chapter lands in one folder.
    return { ...gallery, series: stub.series, chapter: stub.chapter ?? gallery.chapter };
  },
};
