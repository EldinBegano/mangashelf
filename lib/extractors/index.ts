import type { ChapterRef, ExtractCtx, ExtractOptions, Extractor, Gallery, SeriesListing } from '../types';
import { asura } from './asura';
import { generic } from './generic';
import { madara } from './madara';
import { mangadex } from './mangadex';
import { manganato } from './manganato';
import { themesia } from './themesia';

/**
 * Site adapters, most specific first, then theme adapters that recognize a page by its markup;
 * `generic` matches everything.
 */
export const EXTRACTORS: Extractor[] = [mangadex, manganato, asura, themesia, madara, generic];

export function pickExtractor(url: URL, document?: Document): Extractor {
  return EXTRACTORS.find((e) => e.matches(url, document)) ?? generic;
}

/** The adapter that lists chapters on this series page, if any. */
export function pickSeriesExtractor(url: URL, document?: Document): Extractor | undefined {
  return EXTRACTORS.find((e) => e.listChapters && e.matchesSeries?.(url, document));
}

export function getExtractor(id: string): Extractor | undefined {
  return EXTRACTORS.find((e) => e.id === id);
}

export async function fetchJson<T>(url: string): Promise<T> {
  // Default credentials: cookies for same-origin APIs (Cloudflare), none cross-origin (CORS `*`).
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json() as Promise<T>;
}

/** The site answered with its Cloudflare check instead of the page. */
export class ChallengeError extends Error {
  constructor() {
    super('The site showed its Cloudflare check. Open one of its chapters in a tab, then retry.');
  }
}

/** Parse fetched HTML; throws ChallengeError for a Cloudflare check. */
export function parseDocument(html: string): Document {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (isChallengePage(doc)) throw new ChallengeError();
  return doc;
}

/** Fetch an HTML page and parse it, with the site's cookies (Cloudflare clearance). */
export async function fetchDocument(url: string): Promise<Document> {
  const res = await fetch(url, { credentials: 'include' });
  // Cloudflare answers its check with a 403; say what it is.
  const doc = parseDocument(await res.text());
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return doc;
}

/**
 * Cloudflare's interstitial replaces the real page until it passes. Its title is
 * localized ("Just a moment...", "Nur einen Moment…"), but it always loads the
 * challenge orchestrator script, which normal pages don't.
 */
export function isChallengePage(doc: Document): boolean {
  return (
    /^just a moment/i.test(doc.title.trim()) ||
    doc.querySelector('script[src*="/cdn-cgi/challenge-platform/"][src*="/orchestrate/"], #challenge-form, #challenge-stage') !== null
  );
}

/** A chapter's pages, or a series page's chapter list. */
export type ScanResult =
  | {
      gallery: Gallery;
      series?: undefined;
      /** Set when the site adapter failed and the generic scan was used instead. */
      warning?: string;
    }
  | { series: SeriesListing; gallery?: undefined; warning?: undefined };

/**
 * A listed chapter as a gallery without pages: enough for its folder name, job label and
 * history key. The job fetches the rest with the extractor's `resolve`.
 */
export function chapterStub(listing: SeriesListing, ref: ChapterRef): Gallery {
  return {
    extractor: listing.extractor,
    site: listing.site,
    series: listing.series,
    originalLanguage: listing.originalLanguage,
    referer: listing.referer,
    volume: ref.volume,
    chapter: ref.chapter,
    title: ref.title,
    language: ref.language,
    groups: ref.groups,
    sourceUrl: ref.sourceUrl,
    refresh: ref.refresh,
    pages: [],
  };
}

export async function scanDocument(
  href: string,
  document: Document,
  options: ExtractOptions,
  fetcher: ExtractCtx['fetchJson'] = fetchJson,
): Promise<ScanResult> {
  if (isChallengePage(document)) {
    throw new Error('The site is still showing its Cloudflare check. Wait until the page loads, then try again.');
  }
  const ctx: ExtractCtx = { url: new URL(href), document, options, fetchJson: fetcher };
  const lister = pickSeriesExtractor(ctx.url, document);
  let listWarning: string | undefined;
  if (lister) {
    try {
      return { series: await lister.listChapters!(ctx) };
    } catch (err) {
      listWarning = `${lister.id}: ${err instanceof Error ? err.message : String(err)}. Showing all page images instead.`;
    }
  }
  const extractor = pickExtractor(ctx.url, document);
  try {
    return { gallery: await extractor.extract(ctx), ...(listWarning && { warning: listWarning }) };
  } catch (err) {
    if (extractor === generic) throw err;
    const warning = `${extractor.id}: ${err instanceof Error ? err.message : String(err)}. Showing all page images instead.`;
    return { gallery: await generic.extract(ctx), warning };
  }
}
