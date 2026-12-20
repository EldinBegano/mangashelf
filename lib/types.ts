import type { FetchAttempt } from './fetch-image';

export interface GalleryPage {
  url: string;
  /** Alternate URLs tried in order when `url` fails (mirrors, other hosts). */
  fallbacks?: string[];
  /** Smaller image for the popup grid; defaults to `url`. */
  thumb?: string;
  width?: number;
  height?: number;
  /** The image is cut into a grid of shuffled tiles; the job puts them back. */
  tiles?: TileGrid;
}

/** Tile `i` of the served image belongs at grid position `order[i]` (row-major). */
export interface TileGrid {
  order: number[];
  cols: number;
  rows: number;
}

export interface Gallery {
  /** Extractor id that produced this gallery. */
  extractor: string;
  /** Human-readable site name, used as the top folder (e.g. "mangadex"). */
  site: string;
  series: string;
  volume?: string;
  chapter?: string;
  title?: string;
  language?: string;
  /** Language the series was first published in (e.g. "ja"); decides the reading direction. */
  originalLanguage?: string;
  summary?: string;
  writers?: string[];
  artists?: string[];
  /** Scanlation groups. */
  groups?: string[];
  genres?: string[];
  tags?: string[];
  /** ComicInfo AgeRating value, e.g. "Teen". */
  ageRating?: string;
  /** Total chapters, once the series is finished. */
  count?: number;
  /** Series cover image URL. */
  cover?: string;
  status?: 'ongoing' | 'completed' | 'hiatus' | 'cancelled';
  sourceUrl: string;
  /** Referer the image host expects; installs a header rule when set. */
  referer?: string;
  pages: GalleryPage[];
  /** Indices of pages to select by default (the detected reader); all when unset. */
  preselect?: number[];
  /** Opaque data an extractor needs to re-resolve expired page URLs. */
  refresh?: unknown;
}

export type MangadexQuality = 'data' | 'data-saver';

export interface ExtractOptions {
  mangadexQuality: MangadexQuality;
  /** Images whose known width or height is below this many pixels are dropped. */
  minSize: number;
  /** Series pages: list chapters in this language when the site has it (MangaDex). */
  seriesLanguage?: string;
}

/** One chapter on a series page: what is known before its pages are fetched. */
export type ChapterRef = Pick<Gallery, 'volume' | 'chapter' | 'title' | 'language' | 'groups' | 'sourceUrl' | 'refresh'> & {
  /** Page count, when the listing says. */
  pageCount?: number;
  /** What the series page calls it, for display only (the folder name doesn't use it). */
  name?: string;
};

/** A series page's chapter list. */
export interface SeriesListing {
  extractor: string;
  site: string;
  series: string;
  sourceUrl: string;
  originalLanguage?: string;
  referer?: string;
  /** Languages the series has chapters in (MangaDex), and the one listed. */
  languages?: string[];
  language?: string;
  /** In reading order. */
  chapters: ChapterRef[];
}

export interface ExtractCtx {
  url: URL;
  document: Document;
  options: ExtractOptions;
  fetchJson<T>(url: string): Promise<T>;
}

export interface ResolveCtx {
  fetchJson: ExtractCtx['fetchJson'];
  /** Fetch and parse an HTML page; throws on a Cloudflare check page. */
  fetchDocument(url: string): Promise<Document>;
}

export interface Extractor {
  id: string;
  /** The chapter pages it reads; theme adapters (Madara, Themesia) look at the page's markup. */
  matches(url: URL, document?: Document): boolean;
  extract(ctx: ExtractCtx): Promise<Gallery>;
  /** Re-resolve page URLs (same order) when they expire mid-download. */
  refresh?(gallery: Gallery, fetchJson: ExtractCtx['fetchJson']): Promise<GalleryPage[]>;
  /** Told the outcome of every image request a job makes for this site. */
  report?(attempt: FetchAttempt): void;
  /** A series page whose chapters `listChapters` can list. */
  matchesSeries?(url: URL, document?: Document): boolean;
  listChapters?(ctx: ExtractCtx): Promise<SeriesListing>;
  /**
   * The full gallery of a listed chapter (see `chapterStub`), fetched without a tab. Runs where
   * jobs run: Firefox's background page or Chrome's offscreen document, both with a DOM.
   */
  resolve?(stub: Gallery, ctx: ResolveCtx): Promise<Gallery>;
}

export type SaveFormat = 'folder' | 'zip' | 'cbz';

export interface Settings {
  baseFolder: string;
  /**
   * Folder template; tokens: {site} {series} {chapter} {title} {volume} {number} {lang} {group},
   * optionally zero-padded like {number:000}. Empty segments are dropped.
   */
  folderTemplate: string;
  format: SaveFormat;
  concurrency: number;
  minSize: number;
  mangadexQuality: MangadexQuality;
  /** Show a desktop notification when a job ends (needs the optional notifications permission). */
  notify: boolean;
  /** Cut webtoon strips (much taller than wide) into pages that fit a screen. */
  splitStrips: boolean;
  /** Language last picked for a MangaDex series' chapter list. */
  seriesLanguage?: string;
}

export interface JobSpec {
  id: string;
  gallery: Gallery;
  /** Indices into gallery.pages to download. */
  pages: number[];
  format: SaveFormat;
  /** Download-relative folder path (folder mode) or archive path without extension. */
  folder: string;
  /** Per-page file name stems (no extension), parallel to `pages`. */
  names: string[];
  concurrency: number;
  /** Started from a private window: kept out of history and storage. */
  incognito: boolean;
  /**
   * Overwrite files of the same name instead of adding " (1)": a chapter downloaded again, or a
   * retried archive replacing the partial one.
   */
  replace?: boolean;
  /** Leave it out of the download history (single images from the context menu). */
  noHistory?: boolean;
  /** Cut webtoon strips into screen-sized pages (see lib/strips.ts). */
  splitStrips?: boolean;
  /** Folder holding the series' chapters, where cover and details.json go (see `seriesFolderPath`). */
  seriesFolder?: string;
  /**
   * `gallery` is a stub from a series listing without pages: the runner fetches the chapter
   * first. `pages` then picks from what it finds (empty: all) and `names` is filled in.
   */
  resolve?: boolean;
}

/** `queued`: waiting for a free slot, see `MAX_RUNNING_JOBS`. */
export type JobStatus = 'queued' | 'running' | 'packing' | 'done' | 'error' | 'cancelled';

export interface JobProgress {
  id: string;
  label: string;
  total: number;
  done: number;
  failed: number[];
  status: JobStatus;
  error?: string;
  incognito: boolean;
  /** Last file written, for showing it in its folder. */
  downloadId?: number;
}
