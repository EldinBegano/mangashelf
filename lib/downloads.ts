import { browser, type Browser } from 'wxt/browser';

/** Whether a completed download of this downloads-relative path still exists on disk. */
export async function hasDownloaded(filename: string): Promise<boolean> {
  const escaped = filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('/', '[/\\\\]');
  const found = await browser.downloads.search({ filenameRegex: `[/\\\\]${escaped}$`, exists: true, state: 'complete', limit: 1 });
  return found.length > 0;
}

/**
 * Start a download and resolve with its id once it is fully written (so blob URLs can be revoked).
 * Private-window downloads stay out of the normal download history: Firefox files
 * them under the private session; Chrome has no such option, so the entry is erased
 * and there is no id to return.
 */
export async function downloadAndWait(
  url: string,
  filename: string,
  incognito = false,
  replace = false,
): Promise<number | undefined> {
  const options: Browser.downloads.DownloadOptions & { incognito?: boolean } = {
    url,
    filename,
    conflictAction: (replace ? 'overwrite' : 'uniquify') as Browser.downloads.FilenameConflictAction,
    saveAs: false,
  };
  if (incognito && import.meta.env.FIREFOX) options.incognito = true;
  const id = await browser.downloads.download(options);
  await new Promise<void>((resolve, reject) => {
    const finish = (state: string | undefined, error?: string) => {
      if (state === 'complete') resolve();
      else if (state === 'interrupted') reject(new Error(`Download interrupted: ${error ?? 'unknown error'}`));
      else return;
      browser.downloads.onChanged.removeListener(listener);
    };
    const listener = (delta: Browser.downloads.DownloadDelta) => {
      if (delta.id === id) finish(delta.state?.current, delta.error?.current);
    };
    browser.downloads.onChanged.addListener(listener);
    browser.downloads.search({ id }).then(([item]) => finish(item?.state, item?.error));
  });
  if (incognito && !import.meta.env.FIREFOX) {
    await browser.downloads.erase({ id });
    return undefined;
  }
  return id;
}
