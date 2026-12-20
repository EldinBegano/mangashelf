import { afterEach, describe, expect, it, vi } from 'vitest';
import { detailsJson, writeSeriesFiles } from '../lib/series-files';
import type { Gallery } from '../lib/types';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);

const gallery = (patch: Partial<Gallery> = {}): Gallery => ({
  extractor: 'mangadex',
  site: 'mangadex',
  series: 'Lost Man',
  sourceUrl: 'https://mangadex.org/chapter/x',
  pages: [],
  ...patch,
});

afterEach(() => vi.unstubAllGlobals());

describe('detailsJson', () => {
  it('writes Mihon local-source fields', () => {
    const json = JSON.parse(
      detailsJson(gallery({ writers: ['A', 'B'], artists: ['C'], summary: 'About', genres: ['Drama'], tags: ['Long Strip'], status: 'hiatus' })),
    );
    expect(json).toEqual({ title: 'Lost Man', author: 'A, B', artist: 'C', description: 'About', genre: ['Drama', 'Long Strip'], status: '6' });
  });

  it('marks an unknown status', () => {
    expect(JSON.parse(detailsJson(gallery()))).toEqual({ title: 'Lost Man', status: '0' });
  });
});

describe('writeSeriesFiles', () => {
  it('saves the cover and details.json', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } })));
    const save = vi.fn(async () => {});
    await writeSeriesFiles(gallery({ cover: 'https://uploads.mangadex.org/covers/x/c.jpg' }), 'a/Lost Man', async () => false, save);
    expect(save.mock.calls.map((c) => (c as unknown as [Blob, string])[1])).toEqual(['a/Lost Man/cover.jpg', 'a/Lost Man/details.json']);
  });

  it('skips a series folder that already has details.json, and checks it once', async () => {
    const hasFile = vi.fn(async () => true);
    const save = vi.fn();
    await writeSeriesFiles(gallery(), 'b/Lost Man', hasFile, save);
    await writeSeriesFiles(gallery(), 'b/Lost Man', hasFile, save);
    expect(hasFile).toHaveBeenCalledTimes(1);
    expect(hasFile).toHaveBeenCalledWith('b/Lost Man/details.json');
    expect(save).not.toHaveBeenCalled();
  });

  it('tries again after a failure', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(undefined);
    await expect(writeSeriesFiles(gallery(), 'c/Lost Man', async () => false, save)).rejects.toThrow('disk full');
    await writeSeriesFiles(gallery(), 'c/Lost Man', async () => false, save);
    expect(save).toHaveBeenCalledTimes(2);
  });
});
