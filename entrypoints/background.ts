import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { downloadAndWait, hasDownloaded } from '@/lib/downloads';
import {
  cancelJob,
  forgetPrivateJobs,
  handleNotificationClicks,
  listJobs,
  recordProgress,
  retryJob,
  startJob,
} from '@/lib/job-host';
import { listen, type ScanFn, type ScanReply } from '@/lib/messages';
import { folderPath, ownsFolder, pageNames, seriesFolderPath, stemFromUrl } from '@/lib/naming';
import { ensureRefererRules } from '@/lib/referer-rules';
import { fetchHtmlInTab } from '@/lib/tab-fetch';
import { cachedScan, cacheScan, forgetScan, richerScan } from '@/lib/scan-cache';
import { getSettings } from '@/lib/settings';
import type { ChapterRef, Gallery, JobSpec, MangadexQuality, SaveFormat, SeriesListing } from '@/lib/types';
import { chapterStub, type ScanResult } from '@/lib/extractors';

const MENU_IMAGE = 'mangashelf-image';
const MENU_PAGE = 'mangashelf-page';

async function scanTab(tabId: number, autoScroll = false, quality?: MangadexQuality, seriesLanguage?: string): Promise<ScanResult> {
  const settings = await getSettings();
  const options = { minSize: settings.minSize, mangadexQuality: quality ?? settings.mangadexQuality, seriesLanguage: seriesLanguage ?? settings.seriesLanguage };
  const tab = await browser.tabs.get(tabId);
  await browser.scripting.executeScript({ target: { tabId }, files: ['/content-scripts/scanner.js'] });
  const [injection] = await browser.scripting.executeScript({
    target: { tabId },
    func: ((opts, scroll) => (globalThis as unknown as { __mangashelfScan: ScanFn }).__mangashelfScan(opts, scroll)) as ScanFn,
    args: [options, autoScroll],
  });
  const reply = injection?.result as ScanReply | undefined;
  if (!reply) throw new Error('The page did not return a scan result');
  if ('error' in reply) throw new Error(reply.error);
  let result: ScanResult = reply;
  // Private tabs stay out of storage.
  if (!tab.incognito && tab.url) {
    result = richerScan((await cachedScan(tabId, tab.url, options))?.result, reply);
    void cacheScan(tabId, tab.url, options, result);
  }
  if (result.gallery) await ensureRefererRules(result.gallery);
  return result;
}

async function startDownload(
  gallery: Gallery,
  pages: number[],
  format: SaveFormat,
  incognito: boolean,
  names?: string[],
  noHistory?: boolean,
) {
  if (pages.length === 0) throw new Error('No pages selected');
  const settings = await getSettings();
  const allNames = pageNames(gallery.pages.length);
  const spec = {
    id: crypto.randomUUID(),
    gallery,
    pages,
    format,
    folder: folderPath(settings.baseFolder, settings.folderTemplate, gallery),
    names: names ?? pages.map((i) => allNames[i]!),
    concurrency: settings.concurrency,
    incognito,
    noHistory,
    replace: ownsFolder(settings.folderTemplate, gallery),
    seriesFolder: seriesFolderPath(settings.baseFolder, settings.folderTemplate, gallery),
    splitStrips: settings.splitStrips,
  };
  await ensureRefererRules(gallery);
  await startJob(spec);
  return spec.id;
}

/** One queued job per chapter; each fetches its pages when its turn comes. */
async function startSeriesDownload(series: SeriesListing, chapters: ChapterRef[], format: SaveFormat, incognito: boolean) {
  if (chapters.length === 0) throw new Error('No chapters selected');
  const settings = await getSettings();
  for (const ref of chapters) {
    const gallery = chapterStub(series, ref);
    const spec: JobSpec = {
      id: crypto.randomUUID(),
      gallery,
      pages: [],
      format,
      folder: folderPath(settings.baseFolder, settings.folderTemplate, gallery),
      names: [],
      concurrency: settings.concurrency,
      incognito,
      resolve: true,
      replace: ownsFolder(settings.folderTemplate, gallery),
      seriesFolder: seriesFolderPath(settings.baseFolder, settings.folderTemplate, gallery),
      splitStrips: settings.splitStrips,
    };
    await startJob(spec);
  }
}

export default defineBackground({
  persistent: true,
  main() {
    listen({
      scan: ({ tabId, autoScroll, mangadexQuality, seriesLanguage }) => scanTab(tabId, autoScroll, mangadexQuality, seriesLanguage),
      download: async ({ gallery, pages, format, tabId }) =>
        startDownload(gallery, pages, format, (await browser.tabs.get(tabId)).incognito),
      'download-series': async ({ series, chapters, format, tabId }) =>
        startSeriesDownload(series, chapters, format, (await browser.tabs.get(tabId)).incognito),
      referer: ({ gallery }) => ensureRefererRules(gallery),
      'fetch-in-tab': ({ url, incognito }) => fetchHtmlInTab(url, incognito),
      jobs: ({ incognito }) => listJobs(incognito),
      cancel: ({ id }) => cancelJob(id),
      retry: ({ id }) => retryJob(id),
      save: ({ url, filename, incognito, replace }) => downloadAndWait(url, filename, incognito, replace),
      'has-file': ({ filename }) => hasDownloaded(filename),
      'job:progress': ({ progress }) => recordProgress(progress),
    });
    handleNotificationClicks();

    browser.runtime.onInstalled.addListener(async () => {
      // Menus survive updates; recreating them with the same id would fail.
      await browser.contextMenus.removeAll();
      browser.contextMenus.create({ id: MENU_IMAGE, title: 'Download image with mangashelf', contexts: ['image'] });
      browser.contextMenus.create({ id: MENU_PAGE, title: 'Download all pages with mangashelf', contexts: ['page'] });
    });

    browser.tabs.onRemoved.addListener((tabId) => forgetScan(tabId));

    browser.windows.onRemoved.addListener(async () => {
      const open = await browser.windows.getAll();
      if (!open.some((w) => w.incognito)) forgetPrivateJobs();
    });

    browser.contextMenus.onClicked.addListener(async (info, tab) => {
      const incognito = tab?.incognito ?? false;
      try {
        if (info.menuItemId === MENU_IMAGE && info.srcUrl) {
          const pageUrl = info.pageUrl ?? tab?.url ?? info.srcUrl;
          const gallery: Gallery = {
            extractor: 'generic',
            site: new URL(pageUrl).hostname.replace(/^www\./, ''),
            series: 'images',
            sourceUrl: pageUrl,
            referer: pageUrl,
            pages: [{ url: info.srcUrl }],
          };
          await startDownload(gallery, [0], 'folder', incognito, [stemFromUrl(info.srcUrl)], true);
        } else if (info.menuItemId === MENU_PAGE && tab?.id !== undefined) {
          const { gallery } = await scanTab(tab.id);
          if (!gallery) throw new Error('This is a series page; pick chapters in the popup');
          const settings = await getSettings();
          await startDownload(gallery, gallery.preselect ?? gallery.pages.map((_, i) => i), settings.format, incognito);
        }
      } catch (err) {
        console.error('[mangashelf] context menu download failed', err);
      }
    });
  },
});
