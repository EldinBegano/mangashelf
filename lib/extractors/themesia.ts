import type { ChapterRef, Extractor, Gallery, GalleryPage } from '../types';
import { sortChapters } from './mangadex';
import { siteName } from './manganato';
import { pageMeta, splitChapter } from './page-meta';

/**
 * Sites on the MangaReader / MangaStream WordPress themes by Themesia (komikstation.org and
 * many scanlator sites). The reader page hands every page URL to `ts_reader.run({...})`, so
 * nothing has to scroll into view. Detected by that markup, on any host.
 */

interface ReaderData {
  sources?: Array<{ source?: string; images?: string[] }>;
  defaultSource?: string;
  protected?: boolean;
}

const READER_CALL = /ts_reader\.run\((\{[\s\S]*?\})\);/;
const CHAPTER_SLUG = /chapter-(\d+(?:[.-]\d+)?)\/?$/i;
const NOT_USED = () => Promise.reject(new Error('Not used by this extractor'));

/** The object the page passes to `ts_reader.run`, if it has one. */
export function readerData(doc: Document): ReaderData | undefined {
  for (const script of doc.querySelectorAll('script:not([src])')) {
    const match = READER_CALL.exec(script.textContent ?? '');
    if (!match) continue;
    try {
      return JSON.parse(match[1]!) as ReaderData;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** Pages of the default server; the other servers' copies are fallbacks. */
export function readerPages(data: ReaderData, base: string): GalleryPage[] {
  const sources = [...(data.sources ?? [])].sort(
    (a, b) => Number(b.source === data.defaultSource) - Number(a.source === data.defaultSource),
  );
  const [main, ...others] = sources.map((s) =>
    (s.images ?? []).map((src) => {
      try {
        return new URL(src.trim(), base).href;
      } catch {
        return '';
      }
    }),
  );
  return (main ?? []).flatMap((url, i) => {
    if (!url) return [];
    const fallbacks = [...new Set(others.map((o) => o[i]).filter((u): u is string => !!u && u !== url))];
    return [fallbacks.length ? { url, fallbacks } : { url }];
  });
}

const chapterFromUrl = (url: URL) => CHAPTER_SLUG.exec(url.pathname)?.[1]?.replace('-', '.');
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() || undefined;

/**
 * The series page's own name: the last breadcrumb. Its heading can carry a suffix the chapter
 * pages don't ("… Bahasa Indonesia"), which would put series downloads in another folder.
 */
function seriesName(doc: Document): string | undefined {
  const crumbs = doc.querySelectorAll('.ts-breadcrumb [itemprop="itemListElement"] [itemprop="name"]');
  return text(crumbs[crumbs.length - 1]) ?? text(doc.querySelector('h1.entry-title'));
}

export const themesia: Extractor = {
  id: 'themesia',
  matches: (_url, doc) => !!doc && readerData(doc) !== undefined,
  async extract({ url, document }): Promise<Gallery> {
    const data = readerData(document);
    const pages = data ? readerPages(data, url.href) : [];
    if (pages.length === 0) {
      throw new Error(data?.protected ? 'This chapter is protected; its pages are not in the page' : 'No pages in the reader data');
    }
    const heading = text(document.querySelector('.headpost .entry-title, h1.entry-title'));
    const fromPage = pageMeta(document, url);
    return {
      extractor: 'themesia',
      site: siteName(url),
      // "All chapters are in <a>Series</a>" under the heading.
      series: text(document.querySelector('.allc a')) ?? (heading && splitChapter(heading)?.series) ?? fromPage.series,
      chapter: (heading && splitChapter(heading)?.chapter) ?? chapterFromUrl(url) ?? fromPage.chapter,
      sourceUrl: url.href,
      referer: `${url.origin}/`,
      pages,
    };
  },
  matchesSeries: (_url, doc) => !!doc?.querySelector('#chapterlist li[data-num] a[href]'),
  async listChapters({ url, document }) {
    const byUrl = new Map<string, ChapterRef>();
    for (const li of document.querySelectorAll('#chapterlist li[data-num]')) {
      const a = li.querySelector('a[href]');
      if (!a) continue;
      const link = new URL(a.getAttribute('href')!, url.href);
      link.hash = '';
      if (link.origin !== url.origin || byUrl.has(link.href)) continue;
      const name = text(li.querySelector('.chapternum')) ?? text(a);
      const num = li.getAttribute('data-num')?.trim();
      const chapter = (num && /^\d+(?:\.\d+)?$/.test(num) ? num : undefined) ?? (name && splitChapter(name)?.chapter) ?? chapterFromUrl(link);
      byUrl.set(link.href, { chapter, name, sourceUrl: link.href });
    }
    if (byUrl.size === 0) throw new Error('No chapters found; the series page layout may have changed');
    return {
      extractor: 'themesia',
      site: siteName(url),
      series: seriesName(document) ?? pageMeta(document, url).series,
      sourceUrl: url.href,
      referer: `${url.origin}/`,
      chapters: sortChapters([...byUrl.values()]),
    };
  },
  async resolve(stub, { fetchDocument }) {
    const url = new URL(stub.sourceUrl);
    const gallery = await themesia.extract({
      url,
      document: await fetchDocument(url.href),
      options: { minSize: 0, mangadexQuality: 'data' },
      fetchJson: NOT_USED,
    });
    // Keep the listing's series name, so every chapter lands in one folder.
    return { ...gallery, series: stub.series, chapter: stub.chapter ?? gallery.chapter };
  },
};
