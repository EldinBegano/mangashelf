import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A storage area backed by a plain object. */
function area(initial: Record<string, unknown> = {}) {
  const data = { ...initial };
  return {
    data,
    get: vi.fn(async (key: string) => (key in data ? { [key]: data[key] } : {})),
    set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(data, items)),
  };
}

const browserMock = { storage: { sync: area(), local: area() } as { sync?: ReturnType<typeof area>; local: ReturnType<typeof area> } };
vi.mock('wxt/browser', () => ({ browser: browserMock }));
const { DEFAULT_SETTINGS, getSettings, saveSettings } = await import('../lib/settings');

beforeEach(() => {
  browserMock.storage = { sync: area(), local: area() };
});

describe('settings', () => {
  it('defaults when nothing is stored', async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('saves to sync and keeps a local copy', async () => {
    await saveSettings({ format: 'cbz' });
    expect(browserMock.storage.sync!.data.settings).toMatchObject({ format: 'cbz' });
    expect(browserMock.storage.local.data.settings).toMatchObject({ format: 'cbz' });
    expect((await getSettings()).format).toBe('cbz');
  });

  it('prefers synced settings over the local copy', async () => {
    browserMock.storage.sync!.data.settings = { format: 'zip' };
    browserMock.storage.local.data.settings = { format: 'folder' };
    expect((await getSettings()).format).toBe('zip');
  });

  it('moves settings from older versions to sync', async () => {
    browserMock.storage.local.data.settings = { baseFolder: 'manga' };
    expect((await getSettings()).baseFolder).toBe('manga');
    await vi.waitFor(() => expect(browserMock.storage.sync!.data.settings).toEqual({ baseFolder: 'manga' }));
  });

  it('works without sync storage', async () => {
    browserMock.storage = { local: area() };
    await saveSettings({ notify: true });
    expect((await getSettings()).notify).toBe(true);
  });

  it('falls back to the local copy when sync fails', async () => {
    browserMock.storage.sync!.get.mockRejectedValue(new Error('sync disabled'));
    browserMock.storage.local.data.settings = { concurrency: 5 };
    expect((await getSettings()).concurrency).toBe(5);
  });
});
