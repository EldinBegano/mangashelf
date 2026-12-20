import { strFromU8, unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArchiveWriter, comicInfo } from '../lib/archive';
import type { FetchedImage } from '../lib/fetch-image';

// No OffscreenCanvas in tests: a test can say how a strip is cut.
const strips = vi.hoisted(() => ({ split: undefined as undefined | ((image: FetchedImage) => FetchedImage[] | undefined) }));
vi.mock('../lib/strips', async (actual) => ({
  ...(await actual<typeof import('../lib/strips')>()),
  splitStrip: async (image: FetchedImage) => strips.split?.(image),
}));
import { abortJob, runJob } from '../lib/job-runner';
import type { Gallery, JobProgress, JobSpec } from '../lib/types';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

const gallery: Gallery = {
  extractor: 'generic',
  site: 'example',
  series: 'Series <1>',
  chapter: '2',
  sourceUrl: 'https://example.com/read/2',
  tags: ['action', 'drama'],
  pages: [
    { url: 'https://cdn.example.com/1.png' },
    { url: 'https://dead.example.com/2.png', fallbacks: ['https://cdn.example.com/2.png'] },
    { url: 'https://cdn.example.com/3.png' },
  ],
};

function spec(patch: Partial<JobSpec> = {}): JobSpec {
  return {
    id: 'job',
    gallery,
    pages: [0, 1, 2],
    format: 'folder',
    folder: 'mangashelf/example/Series _1_/Ch.2',
    names: ['001', '002', '003'],
    concurrency: 2,
    incognito: false,
    ...patch,
  };
}

function stubFetch(missing: string[] = []) {
  const fetch = vi.fn(async (url: string) => {
    if (url.includes('dead.example.com') || missing.some((m) => url.includes(m))) return new Response('nope', { status: 404 });
    return new Response(PNG, { headers: { 'content-type': 'image/png' } });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function hooks() {
  const saved: Array<{ filename: string; blob: Blob }> = [];
  const updates: JobProgress[] = [];
  return {
    saved,
    updates,
    save: async (blob: Blob, filename: string) => void saved.push({ filename, blob }),
    progress: (p: JobProgress) => void updates.push(p),
  };
}

afterEach(() => {
  strips.split = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('runJob', () => {
  it('saves each page into the folder, using fallbacks', async () => {
    const fetch = stubFetch();
    const h = hooks();
    const result = await runJob(spec(), h);
    expect(result).toMatchObject({ status: 'done', done: 3, failed: [], total: 3 });
    expect(h.saved.map((s) => s.filename).sort()).toEqual([
      'mangashelf/example/Series _1_/Ch.2/001.png',
      'mangashelf/example/Series _1_/Ch.2/002.png',
      'mangashelf/example/Series _1_/Ch.2/003.png',
    ]);
    expect(fetch).toHaveBeenCalledWith('https://cdn.example.com/2.png', expect.anything());
    expect(h.updates[0]).toMatchObject({ status: 'running', done: 0 });
  });

  it('adds cover and details.json to the series folder once a chapter is done', async () => {
    stubFetch();
    const h = hooks();
    await runJob(
      spec({ seriesFolder: 'mangashelf/example/Series _1_', gallery: { ...gallery, cover: 'https://cdn.example.com/cover.png' } }),
      { ...h, hasFile: async () => false },
    );
    expect(h.saved.map((s) => s.filename).slice(-2)).toEqual([
      'mangashelf/example/Series _1_/cover.png',
      'mangashelf/example/Series _1_/details.json',
    ]);
  });

  it('downloads only the selected pages with their original numbers', async () => {
    stubFetch();
    const h = hooks();
    await runJob(spec({ pages: [2], names: ['003'] }), h);
    expect(h.saved.map((s) => s.filename)).toEqual(['mangashelf/example/Series _1_/Ch.2/003.png']);
  });

  it('builds an ordered CBZ with ComicInfo.xml', async () => {
    stubFetch();
    const h = hooks();
    const result = await runJob(spec({ format: 'cbz' }), h);
    expect(result.status).toBe('done');
    expect(h.saved).toHaveLength(1);
    expect(h.saved[0]!.filename).toBe('mangashelf/example/Series _1_/Ch.2.cbz');
    const files = unzipSync(new Uint8Array(await h.saved[0]!.blob.arrayBuffer()));
    expect(Object.keys(files)).toEqual(['001.png', '002.png', '003.png', 'ComicInfo.xml']);
    expect(files['001.png']).toEqual(PNG);
    const info = strFromU8(files['ComicInfo.xml']!);
    expect(info).toContain('<Series>Series &lt;1&gt;</Series>');
    expect(info).toContain('<PageCount>3</PageCount>');
    expect(info).toContain('<Page Image="2" ImageSize=');
    expect(info).toContain('<Tags>action, drama</Tags>');
    expect(info).not.toContain('<Manga>');
  });

  it('keeps archive pages in order when later pages finish first, skipping failed ones', async () => {
    const delays: Record<string, number> = { '1.png': 30, '2.png': 0, '3.png': 10 };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('dead.example.com') || url.includes('/missing/')) return new Response('nope', { status: 404 });
        await new Promise((r) => setTimeout(r, delays[url.split('/').pop()!]));
        return new Response(new Uint8Array([...PNG, Number(url.at(-5))]), { headers: { 'content-type': 'image/png' } });
      }),
    );
    const h = hooks();
    const g = { ...gallery, pages: [...gallery.pages, { url: 'https://cdn.example.com/missing/4.png' }] };
    const result = await runJob(spec({ gallery: g, format: 'cbz', pages: [3, 0, 1, 2], names: ['000', '001', '002', '003'], concurrency: 4 }), h);
    expect(result).toMatchObject({ status: 'done', done: 3, failed: [3] });
    const files = unzipSync(new Uint8Array(await h.saved[0]!.blob.arrayBuffer()));
    expect(Object.keys(files)).toEqual(['001.png', '002.png', '003.png', 'ComicInfo.xml']);
    expect(files['003.png']!.at(-1)).toBe(3);
    expect(strFromU8(files['ComicInfo.xml']!)).toContain('<PageCount>3</PageCount>');
  });

  it('builds a plain ZIP without ComicInfo.xml', async () => {
    stubFetch();
    const h = hooks();
    await runJob(spec({ format: 'zip' }), h);
    const files = unzipSync(new Uint8Array(await h.saved[0]!.blob.arrayBuffer()));
    expect(Object.keys(files)).toEqual(['001.png', '002.png', '003.png']);
  });

  it('names files by their real format, not the content type the server claims', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(jpeg, { headers: { 'content-type': 'image/png' } })));
    const h = hooks();
    await runJob(spec({ pages: [0], names: ['001'] }), h);
    expect(h.saved.map((s) => s.filename)).toEqual(['mangashelf/example/Series _1_/Ch.2/001.jpg']);
    expect(h.saved[0]!.blob.type).toBe('image/jpeg');
  });

  it('reports failed pages and still saves the rest', async () => {
    stubFetch(['/3.png']);
    const h = hooks();
    const result = await runJob(spec(), h);
    expect(result).toMatchObject({ status: 'done', done: 2, failed: [2] });
    expect(h.saved).toHaveLength(2);
  });

  it('refreshes expired URLs again when the job outlives the first refresh', async () => {
    // Each at-home call hands out a new node whose URLs work for 15 minutes; every page takes 20.
    let now = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    let node = 0;
    let issuedAt = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/at-home/server/')) {
          node++;
          issuedAt = now;
          return Response.json({ baseUrl: `https://node${node}.example`, chapter: { hash: 'h', data: ['1.png', '2.png'], dataSaver: [] } });
        }
        if (!url.startsWith(`https://node${node}.example/`) || now - issuedAt >= 15 * 60_000) return new Response('', { status: 404 });
        now += 20 * 60_000;
        return new Response(PNG, { headers: { 'content-type': 'image/png' } });
      }),
    );
    const mangadex: Gallery = {
      ...gallery,
      extractor: 'mangadex',
      refresh: { chapterId: 'c', quality: 'data' },
      pages: [{ url: 'https://expired.example/data/h/1.png' }, { url: 'https://expired.example/data/h/2.png' }],
    };
    const result = await runJob(spec({ gallery: mangadex, pages: [0, 1], names: ['001', '002'], concurrency: 1 }), hooks());
    expect(result).toMatchObject({ status: 'done', done: 2, failed: [] });
    expect(node).toBe(2);
  });

  it('stops when cancelled, keeping finished pages and not counting the aborted one as failed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit) => {
        if (url.includes('/1.png')) return Promise.resolve(new Response(PNG, { headers: { 'content-type': 'image/png' } }));
        queueMicrotask(() => abortJob('job'));
        return new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)));
      }),
    );
    const h = hooks();
    const result = await runJob(spec({ pages: [0, 2], names: ['001', '003'], concurrency: 1 }), h);
    expect(result).toMatchObject({ status: 'cancelled', done: 1, failed: [] });
    expect(result.error).toBeUndefined();
    expect(h.saved.map((s) => s.filename)).toEqual(['mangashelf/example/Series _1_/Ch.2/001.png']);
    expect(abortJob('job')).toBe(false);
  });

  it('saves no partial archive when cancelled', async () => {
    stubFetch();
    const h = hooks();
    h.progress = (p) => void (p.done === 1 && abortJob('job'));
    const result = await runJob(spec({ format: 'cbz', concurrency: 1 }), h);
    expect(result.status).toBe('cancelled');
    expect(h.saved).toHaveLength(0);
  });

  it('remembers the last download id so the file can be shown', async () => {
    stubFetch();
    let id = 40;
    const result = await runJob(spec({ format: 'zip' }), { ...hooks(), save: async () => ++id });
    expect(result.downloadId).toBe(41);
  });

  it('errors when nothing could be downloaded', async () => {
    stubFetch(['cdn.example.com']);
    const h = hooks();
    const result = await runJob(spec({ format: 'cbz' }), h);
    expect(result.status).toBe('error');
    expect(result.error).toBe('No pages downloaded');
    expect(h.saved).toHaveLength(0);
  });
});

const pages = (n: number) => Array.from({ length: n }, () => ({ bytes: 1 }));

describe('comicInfo', () => {
  const elements = (xml: string) => [...xml.matchAll(/^  <(\w+)>/gm)].map((m) => m[1]);

  it('writes every field in schema order', () => {
    const xml = comicInfo(
      {
        ...gallery,
        title: 'Title',
        volume: '13',
        count: 168,
        summary: 'About\u0001 it',
        writers: ['A', 'B'],
        artists: ['C'],
        groups: ['Group'],
        genres: ['Drama'],
        language: 'en',
        originalLanguage: 'ja',
        ageRating: 'Teen',
      },
      pages(3),
    );
    expect(elements(xml)).toEqual([
      'Title', 'Series', 'Number', 'Count', 'Volume', 'Summary', 'Writer', 'Penciller', 'Translator',
      'Genre', 'Tags', 'Web', 'PageCount', 'LanguageISO', 'Manga', 'AgeRating', 'Pages',
    ]);
    expect(xml).toContain('<Writer>A, B</Writer>');
    expect(xml).toContain('<Summary>About it</Summary>');
  });

  it.each([
    ['ja', 'YesAndRightToLeft'],
    ['ko', 'Yes'],
    ['zh-hk', 'Yes'],
  ])('reading direction for %s originals: %s', (originalLanguage, manga) => {
    expect(comicInfo({ ...gallery, originalLanguage }, pages(1))).toContain(`<Manga>${manga}</Manga>`);
  });

  it('leaves the reading direction to the reader app when the origin is unknown', () => {
    expect(comicInfo({ ...gallery, extractor: 'manganato' }, pages(1))).not.toContain('<Manga>');
  });

  it('drops volumes that are not whole numbers', () => {
    expect(comicInfo({ ...gallery, volume: '1.5' }, pages(1))).not.toContain('<Volume>');
  });

  it('lists page sizes, marking the cover and spreads', () => {
    const xml = comicInfo(gallery, [
      { bytes: 10, width: 800, height: 1200 },
      { bytes: 20, width: 1600, height: 1200 },
      { bytes: 30 },
    ]);
    expect(xml).toContain('<Page Image="0" Type="FrontCover" ImageSize="10" ImageWidth="800" ImageHeight="1200" />');
    expect(xml).toContain('<Page Image="1" DoublePage="true" ImageSize="20" ImageWidth="1600" ImageHeight="1200" />');
    expect(xml).toContain('<Page Image="2" ImageSize="30" />');
  });

  it('omits unknown fields', () => {
    const xml = comicInfo({ ...gallery, chapter: undefined, tags: undefined }, pages(1));
    expect(xml).not.toContain('<Number>');
    expect(xml).not.toContain('<Tags>');
    expect(xml).toContain('<Web>https://example.com/read/2</Web>');
  });
});

describe('ArchiveWriter', () => {
  it('writes sizes and CRC into the local headers, without data descriptors', async () => {
    const zip = new ArchiveWriter(new Date(2026, 10, 21, 13, 45, 30));
    zip.add('a.txt', new TextEncoder().encode('hello'));
    const bytes = new Uint8Array(await zip.finish('application/zip').arrayBuffer());
    const v = new DataView(bytes.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint16(6, true) & 0x8).toBe(0); // no data descriptor
    expect(v.getUint16(8, true)).toBe(0); // stored
    expect(v.getUint32(14, true)).toBe(0x3610a686); // crc32("hello")
    expect(v.getUint32(18, true)).toBe(5);
    expect(v.getUint32(22, true)).toBe(5);
    expect(v.getUint16(12, true)).toBe(((2026 - 1980) << 9) | (11 << 5) | 21);
    expect(strFromU8(unzipSync(bytes)['a.txt']!)).toBe('hello');
  });

  it('flags and keeps non-ASCII names', async () => {
    const zip = new ArchiveWriter();
    zip.add('第1話.png', PNG);
    zip.add('plain.png', PNG);
    const bytes = new Uint8Array(await zip.finish('application/zip').arrayBuffer());
    expect(new DataView(bytes.buffer).getUint16(6, true) & 0x800).toBe(0x800);
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(['第1話.png', 'plain.png']);
    expect(files['第1話.png']).toEqual(PNG);
  });

  it('writes a valid empty archive', async () => {
    const bytes = new Uint8Array(await new ArchiveWriter().finish('application/zip').arrayBuffer());
    expect(bytes.length).toBe(22);
    expect(unzipSync(bytes)).toEqual({});
  });
});

describe('runJob with a series chapter', () => {
  const stub: Gallery = { extractor: 'manganato', site: 'manganami', series: 'Berserk', chapter: '2', sourceUrl: 'https://www.manganami.com/manga/berserk/chapter-2', pages: [] };
  const resolved: Gallery = { ...gallery, extractor: 'manganato' };
  const seriesSpec = (patch: Partial<JobSpec> = {}) => spec({ gallery: stub, pages: [], names: [], resolve: true, ...patch });

  it('fetches the chapter first, then downloads all its pages', async () => {
    const { manganato } = await import('../lib/extractors/manganato');
    const resolve = vi.spyOn(manganato, 'resolve').mockResolvedValue(resolved);
    stubFetch();
    const h = hooks();
    const prepare = vi.fn(async () => {});
    const result = await runJob(seriesSpec(), { ...h, prepare });
    expect(resolve).toHaveBeenCalledWith(stub, expect.anything());
    expect(prepare).toHaveBeenCalledWith(resolved);
    expect(result).toMatchObject({ status: 'done', done: 3, total: 3 });
    expect(h.saved.map((s) => s.filename.split('/').pop()).sort()).toEqual(['001.png', '002.png', '003.png']);
  });

  it('a retry downloads only the failed pages, with their numbers', async () => {
    const { manganato } = await import('../lib/extractors/manganato');
    vi.spyOn(manganato, 'resolve').mockResolvedValue(resolved);
    stubFetch();
    const h = hooks();
    await runJob(seriesSpec({ pages: [2] }), h);
    expect(h.saved.map((s) => s.filename.split('/').pop())).toEqual(['003.png']);
  });

  it('fails the job when the chapter cannot be fetched', async () => {
    const { manganato } = await import('../lib/extractors/manganato');
    vi.spyOn(manganato, 'resolve').mockRejectedValue(new Error('HTTP 503'));
    const h = hooks();
    const result = await runJob(seriesSpec(), h);
    expect(result).toMatchObject({ status: 'error', error: 'HTTP 503', total: 0 });
    expect(h.updates.at(-1)).toMatchObject({ status: 'error' });
  });
});

describe('runJob with webtoon strips', () => {
  const piece = (n: number): FetchedImage => ({ data: new Uint8Array([n]), type: 'image/webp', ext: 'webp' });

  it('saves each piece of a strip as its own page', async () => {
    stubFetch();
    strips.split = (image) => (image.data.length ? [piece(1), piece(2), piece(3)] : undefined);
    const h = hooks();
    const result = await runJob(spec({ pages: [0], names: ['001'], splitStrips: true }), h);
    expect(result).toMatchObject({ status: 'done', done: 1 });
    expect(h.saved.map((s) => s.filename.split('/').pop())).toEqual(['001-01.webp', '001-02.webp', '001-03.webp']);
  });

  it('keeps pieces in reading order inside an archive', async () => {
    stubFetch();
    let call = 0;
    strips.split = () => (++call === 1 ? [piece(1), piece(2)] : undefined);
    const h = hooks();
    await runJob(spec({ format: 'cbz', pages: [0, 2], names: ['001', '003'], concurrency: 1, splitStrips: true }), h);
    const files = Object.keys(unzipSync(new Uint8Array(await h.saved[0]!.blob.arrayBuffer())));
    expect(files).toEqual(['001-01.webp', '001-02.webp', '003.png', 'ComicInfo.xml']);
  });

  it('leaves strips alone when splitting is off', async () => {
    stubFetch();
    strips.split = () => [piece(1), piece(2)];
    const h = hooks();
    await runJob(spec({ pages: [0], names: ['001'] }), h);
    expect(h.saved.map((s) => s.filename.split('/').pop())).toEqual(['001.png']);
  });
});

describe('Long Strip tag', () => {
  const png = (width: number, height: number) => {
    const b = new Uint8Array(64);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    new DataView(b.buffer).setUint32(16, width);
    new DataView(b.buffer).setUint32(20, height);
    return b;
  };
  const run = async (heights: number[]) => {
    let i = 0;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(png(800, heights[i++ % heights.length]!), { headers: { 'content-type': 'image/png' } })));
    const h = hooks();
    await runJob(spec({ format: 'cbz', pages: heights.map((_, j) => j), names: heights.map((_, j) => String(j + 1).padStart(3, '0')), concurrency: 1 }), h);
    const files = unzipSync(new Uint8Array(await h.saved[0]!.blob.arrayBuffer()));
    return new TextDecoder().decode(files['ComicInfo.xml']);
  };

  it('tags a chapter made of webtoon strips', async () => {
    expect(await run([600, 14000, 14000])).toContain('Long Strip');
  });

  it('leaves ordinary pages untagged', async () => {
    expect(await run([1200, 1200, 14000])).not.toContain('Long Strip');
  });
});

describe('comicInfo Long Strip', () => {
  it('adds the tag once', () => {
    expect(comicInfo({ ...gallery, tags: ['Action'] }, pages(3), true)).toContain('<Tags>Action, Long Strip</Tags>');
    expect(comicInfo({ ...gallery, tags: ['Long Strip'] }, pages(3), true)).toContain('<Tags>Long Strip</Tags>');
  });
});
