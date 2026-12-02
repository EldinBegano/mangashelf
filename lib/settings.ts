import { browser } from 'wxt/browser';
import type { Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  baseFolder: 'mangashelf',
  folderTemplate: '{site}/{series}/{chapter}',
  format: 'folder',
  concurrency: 3,
  minSize: 300,
  mangadexQuality: 'data',
  notify: false,
  splitStrips: false,
};

type Stored = Partial<Settings> | undefined;

/**
 * Settings live in `storage.sync`, so they follow the browser profile through Firefox Sync or
 * Chrome sync, with a copy in `storage.local` in case sync storage is unavailable. Versions
 * before 0.5.1 kept them only locally; those are copied to sync the first time they are read.
 */
export async function getSettings(): Promise<Settings> {
  let stored: Stored;
  try {
    stored = (await browser.storage.sync.get('settings')).settings as Stored;
  } catch {
    // Sync storage disabled or unavailable: the local copy is used.
  }
  if (!stored) {
    stored = (await browser.storage.local.get('settings')).settings as Stored;
    if (stored) browser.storage.sync?.set({ settings: stored }).catch(() => {});
  }
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await Promise.all([
    browser.storage.sync?.set({ settings: next }).catch(() => {}),
    browser.storage.local.set({ settings: next }),
  ]);
  return next;
}
