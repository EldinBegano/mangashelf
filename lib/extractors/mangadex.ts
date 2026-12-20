import type { FetchAttempt } from '../fetch-image';
import type { ChapterRef, ExtractCtx, Extractor, Gallery, GalleryPage, MangadexQuality, SeriesListing } from '../types';

const API = 'https://api.mangadex.org';
const UPLOADS = 'https://uploads.mangadex.org';
const REPORT = 'https://api.mangadex.network/report';
const UUID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const CHAPTER_PATH = new RegExp(`^/chapter/${UUID}`, 'i');
const TITLE_PATH = new RegExp(`^/title/${UUID}`, 'i');
/** The feed's largest page size. */
const FEED_LIMIT = 500;
/** MangaDex rejects offset + limit past this. */
const FEED_MAX = 10_000;
/** The API docs allow 40 at-home/server requests a minute. */
const AT_HOME_PER_MINUTE = 40;

type LocalizedString = Record<string, string>;

interface Relationship {
  id: string;
  type: string;
  /** Present when the request asked for this type with includes[]. */
  attributes?: unknown;
}

interface MangaAttributes {
  title?: LocalizedString;
  altTitles?: LocalizedString[];
  description?: LocalizedString;
  originalLanguage?: string;
  availableTranslatedLanguages?: (string | null)[];
  status?: string;
  lastChapter?: string | null;
  contentRating?: string;
  tags?: Array<{ attributes: { name: LocalizedString; group: string } }>;
}

interface ChapterData {
  id: string;
  attributes: {
    volume: string | null;
    chapter: string | null;
    title: string | null;
    translatedLanguage: string;
    externalUrl: string | null;
    pages?: number;
    /** Taken down; its pages can't be fetched. */
    isUnavailable?: boolean;
  };
  relationships: Relationship[];
}

interface ChapterResponse {
  data: ChapterData;
}

interface MangaResponse {
  data: { attributes?: MangaAttributes; relationships: Relationship[] };
}

interface FeedResponse {
  data: ChapterData[];
  total: number;
}

interface AtHomeResponse {
  baseUrl: string;
  chapter: { hash: string; data: string[]; dataSaver: string[] };
}

interface RefreshData {
  chapterId: string;
  quality: MangadexQuality;
}

/** MangaDex content ratings as ComicInfo AgeRating values; "safe" makes no age claim. */
const AGE_RATING: Record<string, string> = {
  suggestive: 'Teen',
  erotica: 'Mature 17+',
  pornographic: 'Adults Only 18+',
};

const STATUSES = ['ongoing', 'completed', 'hiatus', 'cancelled'] as const;

export function chapterIdFrom(url: URL): string | undefined {
  return CHAPTER_PATH.exec(url.pathname)?.[1]?.toLowerCase();
}

export function mangaIdFrom(url: URL): string | undefined {
  return TITLE_PATH.exec(url.pathname)?.[1]?.toLowerCase();
}

function mangaTitle(title: LocalizedString = {}, altTitles: LocalizedString[] = []): string | undefined {
  return (
    title.en ??
    altTitles.find((t) => t.en)?.en ??
    title['ja-ro'] ??
    Object.values(title)[0]
  );
}

function related<T>(relationships: Relationship[], type: string): T[] {
  return relationships.flatMap((r) => (r.type === type && r.attributes ? [r.attributes as T] : []));
}

const localized = (s: LocalizedString = {}, lang?: string): string | undefined =>
  (lang && s[lang]) || s.en || Object.values(s)[0];

/** Authors, artists and cover. They belong to the manga, not the chapter, so they need a second request. */
async function mangaDetails(chapter: ChapterResponse, fetchJson: ExtractCtx['fetchJson']) {
  const mangaId = chapter.data.relationships.find((r) => r.type === 'manga')?.id;
  if (!mangaId) return {};
  try {
    const { data } = await fetchJson<MangaResponse>(
      `${API}/manga/${mangaId}?includes[]=author&includes[]=artist&includes[]=cover_art`,
    );
    const names = (type: string) => related<{ name: string }>(data.relationships, type).map((p) => p.name);
    const coverFile = related<{ fileName?: string }>(data.relationships, 'cover_art')[0]?.fileName;
    return {
      writers: names('author'),
      artists: names('artist'),
      cover: coverFile ? `${UPLOADS}/covers/${mangaId}/${coverFile}` : undefined,
    };
  } catch {
    // Only metadata; the chapter downloads fine without it.
    return {};
  }
}

export function pagesFromAtHome(home: AtHomeResponse, quality: MangadexQuality): GalleryPage[] {
  const { hash, data, dataSaver } = home.chapter;
  const files = quality === 'data' ? data : dataSaver;
  return files.map((file, i) => ({
    url: `${home.baseUrl}/${quality}/${hash}/${file}`,
    fallbacks: home.baseUrl === UPLOADS ? [] : [`${UPLOADS}/${quality}/${hash}/${file}`],
    thumb: dataSaver[i] ? `${home.baseUrl}/data-saver/${hash}/${dataSaver[i]}` : undefined,
  }));
}

/**
 * MangaDex@Home servers (any host outside mangadex.org) count on clients reporting each image
 * request, as the API docs ask. Fire and forget: a lost report doesn't affect the download.
 */
export function reportAtHome(a: FetchAttempt): void {
  if (/(^|\.)mangadex\.org$/.test(new URL(a.url).hostname)) return;
  const body = JSON.stringify({ url: a.url, success: a.success, bytes: a.bytes, duration: a.ms, cached: a.cached });
  fetch(REPORT, { method: 'POST', headers: { 'content-type': 'application/json' }, body }).catch(() => {});
}

/** Start times of recent at-home requests from this context. */
const atHomeCalls: number[] = [];

/** Wait until another at-home request fits in the rate limit; matters when a series is queued. */
async function atHomeSlot(now = Date.now): Promise<void> {
  for (;;) {
    const t = now();
    while (atHomeCalls.length && t - atHomeCalls[0]! >= 60_000) atHomeCalls.shift();
    if (atHomeCalls.length < AT_HOME_PER_MINUTE) {
      atHomeCalls.push(t);
      return;
    }
    await new Promise((r) => setTimeout(r, atHomeCalls[0]! + 60_000 - t));
  }
}

async function atHome(chapterId: string, fetchJson: ExtractCtx['fetchJson']) {
  await atHomeSlot();
  return fetchJson<AtHomeResponse>(`${API}/at-home/server/${chapterId}`);
}

async function chapterGallery(
  chapterId: string,
  sourceUrl: string,
  quality: MangadexQuality,
  fetchJson: ExtractCtx['fetchJson'],
): Promise<Gallery> {
  const chapterRequest = fetchJson<ChapterResponse>(`${API}/chapter/${chapterId}?includes[]=manga&includes[]=scanlation_group`);
  const [chapter, home, people] = await Promise.all([
    chapterRequest,
    atHome(chapterId, fetchJson),
    chapterRequest.then((c) => mangaDetails(c, fetchJson)),
  ]);
  const attrs = chapter.data.attributes;
  if (attrs.externalUrl) throw new Error(`Chapter is hosted externally: ${attrs.externalUrl}`);
  const manga = related<MangaAttributes>(chapter.data.relationships, 'manga')[0];
  const tagNames = (pick: (group: string) => boolean) =>
    (manga?.tags ?? []).flatMap(({ attributes: t }) => (pick(t.group) ? [localized(t.name) ?? ''] : [])).filter(Boolean);
  const lastChapter = manga?.lastChapter ?? '';
  return {
    extractor: 'mangadex',
    site: 'mangadex',
    series: mangaTitle(manga?.title, manga?.altTitles) ?? chapterId,
    volume: attrs.volume ?? undefined,
    chapter: attrs.chapter ?? undefined,
    title: attrs.title || undefined,
    language: attrs.translatedLanguage,
    originalLanguage: manga?.originalLanguage,
    summary: localized(manga?.description, attrs.translatedLanguage),
    ...people,
    groups: groupNames(chapter.data),
    genres: tagNames((group) => group === 'genre'),
    // Themes, formats ("Long Strip") and content warnings.
    tags: tagNames((group) => group !== 'genre'),
    ageRating: AGE_RATING[manga?.contentRating ?? ''],
    status: STATUSES.find((s) => s === manga?.status),
    count: manga?.status === 'completed' && /^\d+$/.test(lastChapter) ? Number(lastChapter) : undefined,
    sourceUrl,
    pages: pagesFromAtHome(home, quality),
    refresh: { chapterId, quality } satisfies RefreshData,
  };
}

const groupNames = (c: ChapterData) => related<{ name: string }>(c.relationships, 'scanlation_group').map((g) => g.name);

/** Numeric sort key of a chapter or volume number; unnumbered ones (oneshots) go last. */
const numberKey = (n: string | null | undefined) => {
  const x = n == null ? NaN : parseFloat(n);
  return Number.isNaN(x) ? Infinity : x;
};

/** Chapters by number, then volume; the API's order (groups) is kept for ties. */
export function sortChapters<T extends Pick<ChapterRef, 'chapter' | 'volume'>>(chapters: T[]): T[] {
  return [...chapters].sort(
    (a, b) => numberKey(a.chapter) - numberKey(b.chapter) || numberKey(a.volume) - numberKey(b.volume),
  );
}

/** The language to list: the one asked for, else English, else the first the series has. */
export function pickLanguage(available: string[], wanted?: string): string | undefined {
  if (wanted && available.includes(wanted)) return wanted;
  return available.includes('en') ? 'en' : available[0];
}

async function listChapters(mangaId: string, url: URL, quality: MangadexQuality, wanted: string | undefined, fetchJson: ExtractCtx['fetchJson']): Promise<SeriesListing> {
  const { data: manga } = await fetchJson<MangaResponse>(`${API}/manga/${mangaId}`);
  const attrs = manga.attributes ?? {};
  const languages = (attrs.availableTranslatedLanguages ?? []).filter((l): l is string => !!l).sort();
  const language = pickLanguage(languages, wanted);
  const chapters: ChapterRef[] = [];
  if (language) {
    const query = [
      `translatedLanguage[]=${encodeURIComponent(language)}`,
      'includes[]=scanlation_group',
      'includeExternalUrl=0',
      'includeEmptyPages=0',
      'includeFuturePublishAt=0',
      // The feed hides some ratings unless asked; the title page shows them all.
      ...['safe', 'suggestive', 'erotica', 'pornographic'].map((r) => `contentRating[]=${r}`),
      'order[volume]=asc',
      'order[chapter]=asc',
      `limit=${FEED_LIMIT}`,
    ].join('&');
    for (let offset = 0; offset + FEED_LIMIT <= FEED_MAX; offset += FEED_LIMIT) {
      const feed = await fetchJson<FeedResponse>(`${API}/manga/${mangaId}/feed?${query}&offset=${offset}`);
      for (const c of feed.data) {
        if (c.attributes.externalUrl || c.attributes.isUnavailable) continue;
        chapters.push({
          volume: c.attributes.volume ?? undefined,
          chapter: c.attributes.chapter ?? undefined,
          title: c.attributes.title || undefined,
          language: c.attributes.translatedLanguage,
          groups: groupNames(c),
          sourceUrl: `${url.origin}/chapter/${c.id}`,
          refresh: { chapterId: c.id, quality } satisfies RefreshData,
          pageCount: c.attributes.pages,
        });
      }
      if (offset + FEED_LIMIT >= feed.total) break;
    }
  }
  return {
    extractor: 'mangadex',
    site: 'mangadex',
    series: mangaTitle(attrs.title, attrs.altTitles) ?? mangaId,
    sourceUrl: url.href,
    originalLanguage: attrs.originalLanguage,
    languages,
    language,
    chapters: sortChapters(chapters),
  };
}

export const mangadex: Extractor = {
  id: 'mangadex',
  matches: (url) => /(^|\.)mangadex\.org$/.test(url.hostname) && chapterIdFrom(url) !== undefined,
  async extract({ url, options, fetchJson }) {
    return chapterGallery(chapterIdFrom(url)!, url.href, options.mangadexQuality, fetchJson);
  },
  matchesSeries: (url) => /(^|\.)mangadex\.org$/.test(url.hostname) && mangaIdFrom(url) !== undefined,
  async listChapters({ url, options, fetchJson }) {
    return listChapters(mangaIdFrom(url)!, url, options.mangadexQuality, options.seriesLanguage, fetchJson);
  },
  async resolve(stub, { fetchJson }) {
    const { chapterId, quality } = stub.refresh as RefreshData;
    return chapterGallery(chapterId, stub.sourceUrl, quality, fetchJson);
  },
  report: reportAtHome,
  // at-home base URLs expire after ~15 minutes; fetch a fresh one.
  async refresh(gallery, fetchJson) {
    const { chapterId, quality } = gallery.refresh as RefreshData;
    return pagesFromAtHome(await atHome(chapterId, fetchJson), quality);
  },
};
