import { ArchiveWriter, comicInfo, type PageInfo } from './archive';
import { ChallengeError, fetchDocument, fetchJson, getExtractor, parseDocument } from './extractors';
import { fetchImage } from './fetch-image';
import { chapterLabel, imageSize, pageNames } from './naming';
import { isStrip, pieceNames, splitStrip } from './strips';
import { writeSeriesFiles } from './series-files';
import { unscramble } from './tiles';
import type { Gallery, GalleryPage, JobProgress, JobSpec } from './types';

/** Re-resolve page URLs at most this often (MangaDex at-home URLs last about 15 minutes). */
const REFRESH_INTERVAL_MS = 60_000;

export interface JobHooks {
  /**
   * Persist one file under the downloads folder; resolves with its download id once it is written.
   * `replace` overrides the spec's choice.
   */
  save(blob: Blob, filename: string, replace?: boolean): Promise<number | undefined | void>;
  /** Whether the download history has this file on disk. */
  hasFile?(filename: string): Promise<boolean>;
  progress(p: JobProgress): void;
  /** Install what a resolved gallery's image hosts need (Referer rules) before fetching. */
  prepare?(gallery: Gallery): Promise<void>;
  /** Fetch a page's HTML through an open tab of its site, for when Cloudflare blocks direct fetches. */
  fetchInTab?(url: string): Promise<string>;
}

/** Sites whose Cloudflare check blocked a direct fetch: later chapters go straight through a tab. */
const challenged = new Set<string>();

/** Jobs running in this context, so they can be cancelled. */
const running = new Map<string, AbortController>();

/** Stop a job running in this context; false when it isn't running here. */
export function abortJob(id: string): boolean {
  const controller = running.get(id);
  controller?.abort();
  return !!controller;
}

export function jobLabel(spec: Pick<JobSpec, 'gallery'>): string {
  const ch = chapterLabel(spec.gallery);
  return ch ? `${spec.gallery.series} · ${ch}` : spec.gallery.series;
}

export function initialProgress(spec: JobSpec): JobProgress {
  return {
    id: spec.id,
    label: jobLabel(spec),
    total: spec.pages.length,
    done: 0,
    failed: [],
    status: 'running',
    incognito: spec.incognito,
  };
}

/**
 * A stub spec from a series listing made real: the chapter's gallery fetched, its pages picked
 * (all, or the ones a retry asks for) and named.
 */
export async function resolveSpec(spec: JobSpec, fetchInTab?: JobHooks['fetchInTab']): Promise<JobSpec> {
  const extractor = getExtractor(spec.gallery.extractor);
  if (!extractor?.resolve) throw new Error(`${spec.gallery.extractor} can't fetch chapters by itself`);
  const fetchDoc = async (url: string) => {
    const host = new URL(url).hostname;
    if (fetchInTab && challenged.has(host)) return parseDocument(await fetchInTab(url));
    try {
      return await fetchDocument(url);
    } catch (err) {
      if (!(err instanceof ChallengeError) || !fetchInTab) throw err;
      challenged.add(host);
      return parseDocument(await fetchInTab(url));
    }
  };
  const gallery = await extractor.resolve(spec.gallery, { fetchJson, fetchDocument: fetchDoc });
  if (gallery.pages.length === 0) throw new Error('No pages found in this chapter');
  const all = pageNames(gallery.pages.length);
  const pages = spec.pages.length ? spec.pages.filter((i) => i < gallery.pages.length) : [...gallery.pages.keys()];
  return { ...spec, gallery, pages, names: pages.map((i) => all[i]!), resolve: false };
}

export async function runJob(spec: JobSpec, hooks: JobHooks): Promise<JobProgress> {
  const controller = new AbortController();
  const { signal } = controller;
  running.set(spec.id, controller);
  if (spec.resolve) {
    try {
      spec = await resolveSpec(spec, hooks.fetchInTab);
      signal.throwIfAborted();
      await hooks.prepare?.(spec.gallery);
    } catch (err) {
      running.delete(spec.id);
      const failed: JobProgress = {
        ...initialProgress(spec),
        status: signal.aborted ? 'cancelled' : 'error',
        ...(!signal.aborted && { error: err instanceof Error ? err.message : String(err) }),
      };
      hooks.progress(failed);
      return failed;
    }
  }
  const { gallery } = spec;
  const progress = initialProgress(spec);
  const save = async (blob: Blob, filename: string) => {
    progress.downloadId = (await hooks.save(blob, filename)) ?? progress.downloadId;
  };
  const report = () => hooks.progress({ ...progress, failed: [...progress.failed] });
  report();

  const onAttempt = getExtractor(gallery.extractor)?.report;
  let pages: GalleryPage[] = gallery.pages;
  let refreshed: Promise<GalleryPage[]> | undefined;
  let refreshedAt = 0;
  const refresh = () => {
    const extractor = getExtractor(gallery.extractor);
    if (!extractor?.refresh) return undefined;
    // Failures share one refresh; a job that outlives the refreshed URLs too gets another.
    if (!refreshed || Date.now() - refreshedAt > REFRESH_INTERVAL_MS) {
      refreshedAt = Date.now();
      refreshed = extractor.refresh(gallery, fetchJson).then((fresh) => (pages = fresh));
    }
    return refreshed;
  };

  // Archive pages go in slot order; ones that finish early wait here for the pages before them.
  const archive = spec.format === 'folder' ? undefined : new ArchiveWriter();
  type Entry = { name: string; data: Uint8Array<ArrayBuffer> };
  const pageInfo: PageInfo[] = [];
  const waiting = new Map<number, Entry[]>();
  let nextSlot = 0;
  const settle = (slot: number, entries: Entry[]) => {
    if (!archive) return;
    waiting.set(slot, entries);
    for (; waiting.has(nextSlot); nextSlot++) {
      const ready = waiting.get(nextSlot)!;
      waiting.delete(nextSlot);
      for (const e of ready) {
        archive.add(e.name, e.data);
        pageInfo.push({ bytes: e.data.length, ...imageSize(e.data) });
      }
    }
  };

  /** Downloaded pages that are webtoon strips: a chapter mostly made of them is tagged "Long Strip". */
  let strips = 0;

  const download = async (slot: number) => {
    const index = spec.pages[slot]!;
    const urlsOf = (p: GalleryPage) => [p.url, ...(p.fallbacks ?? [])];
    let page = pages[index]!;
    let image;
    try {
      image = await fetchImage(urlsOf(page), signal, onAttempt);
    } catch (err) {
      if (signal.aborted) throw err;
      const fresh = (await refresh()?.catch(() => undefined))?.[index];
      if (!fresh) throw err;
      page = fresh;
      image = await fetchImage(urlsOf(page), signal, onAttempt);
    }
    if (page.tiles) image = await unscramble(image, page.tiles);
    const size = imageSize(image.data);
    if (size && isStrip(size.width, size.height)) strips++;
    // A webtoon strip becomes several pages, "002-01", "002-02", …
    const pieces = (spec.splitStrips && (await splitStrip(image).catch(() => undefined))) || [image];
    const stems = pieces.length > 1 ? pieceNames(spec.names[slot]!, pieces.length) : [spec.names[slot]!];
    const entries = pieces.map((p, i) => ({ name: `${stems[i]}.${p.ext}`, data: p.data, type: p.type }));
    if (spec.format === 'folder') {
      for (const e of entries) await save(new Blob([e.data], { type: e.type }), `${spec.folder}/${e.name}`);
      return [];
    }
    return entries.map(({ name, data }) => ({ name, data }));
  };

  let next = 0;
  const worker = async () => {
    while (next < spec.pages.length && !signal.aborted) {
      const slot = next++;
      let entries: Entry[] = [];
      try {
        entries = await download(slot);
        progress.done++;
      } catch (err) {
        if (signal.aborted) break;
        const index = spec.pages[slot]!;
        console.warn(`[mangashelf] page ${index + 1} failed`, err);
        progress.failed.push(index);
      }
      settle(slot, entries);
      report();
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.max(1, spec.concurrency) }, worker));
    signal.throwIfAborted();
    if (archive) {
      if (archive.count === 0) throw new Error('No pages downloaded');
      progress.status = 'packing';
      report();
      if (spec.format === 'cbz') {
        archive.add('ComicInfo.xml', new TextEncoder().encode(comicInfo(gallery, pageInfo, strips * 2 > progress.done)));
      }
      const type = spec.format === 'cbz' ? 'application/vnd.comicbook+zip' : 'application/zip';
      await save(archive.finish(type), `${spec.folder}.${spec.format}`);
    }
    progress.status = progress.done === 0 ? 'error' : 'done';
    if (progress.done === 0) progress.error = 'No pages downloaded';
    else if (spec.seriesFolder && hooks.hasFile) {
      await writeSeriesFiles(gallery, spec.seriesFolder, hooks.hasFile, (b, f) => hooks.save(b, f, true)).catch((err) =>
        console.warn('[mangashelf] series files not saved', err),
      );
    }
  } catch (err) {
    progress.status = signal.aborted ? 'cancelled' : 'error';
    if (!signal.aborted) progress.error = err instanceof Error ? err.message : String(err);
  } finally {
    running.delete(spec.id);
  }
  report();
  return progress;
}
