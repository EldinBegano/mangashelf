import { afterEach, describe, expect, it, vi } from 'vitest';
import { chapterStub, pickExtractor, scanDocument } from '../lib/extractors';
import { madara } from '../lib/extractors/madara';
import { pageMeta, splitChapter, stripSiteName } from '../lib/extractors/page-meta';
import { themesia } from '../lib/extractors/themesia';
import { fixture, htmlDocument, options, routes } from './helpers';

const MADARA_CHAPTER = 'https://www.mangaread.org/manga/one-piece/chapter-1100/';
const MADARA_SERIES = 'https://www.mangaread.org/manga/one-piece/';
const THEMESIA_CHAPTER = 'https://komikstation.org/suna-mahou-chapter-21/';
const THEMESIA_SERIES = 'https://komikstation.org/manga/suna-mahou/';
const doc = (name: string) => htmlDocument(fixture(name));
const notUsed = () => Promise.reject(new Error('not used'));

async function scan(url: string, name: string) {
  return scanDocument(url, doc(name), options, routes({}));
}

afterEach(() => vi.unstubAllGlobals());

describe('madara', () => {
  it('is picked by the page markup, not the host', () => {
    expect(pickExtractor(new URL('https://any-host.example/x/'), doc('madara-chapter.html')).id).toBe('madara');
    expect(pickExtractor(new URL('https://any-host.example/x/'), htmlDocument('<body></body>')).id).toBe('generic');
  });

  it('reads every reader image, the series and the chapter', async () => {
    const { gallery, warning } = await scan(MADARA_CHAPTER, 'madara-chapter.html');
    expect(warning).toBeUndefined();
    expect(gallery).toMatchObject({
      extractor: 'madara',
      site: 'mangaread',
      series: 'One Piece',
      chapter: '1100',
      referer: 'https://www.mangaread.org/',
    });
    expect(gallery!.pages.map((p) => p.url)).toEqual(
      [1, 2, 3].map((n) => `https://www.mangaread.org/wp-content/uploads/WP-manga/data/m/c/one_piece_1100_${n}.jpg`),
    );
  });

  it('prefers the preloaded image list', async () => {
    const page = doc('madara-chapter.html');
    const script = page.createElement('script');
    script.textContent = 'var chapter_preloaded_images = ["https:\\/\\/cdn.example\\/a.jpg", "https:\\/\\/cdn.example\\/b.jpg"], chapter_images_per_page = 1;';
    page.body.append(script);
    const gallery = await madara.extract({ url: new URL(MADARA_CHAPTER), document: page, options, fetchJson: notUsed });
    expect(gallery.pages.map((p) => p.url)).toEqual(['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg']);
  });

  it('lists chapters on the series page', async () => {
    const { series } = await scan(MADARA_SERIES, 'madara-series.html');
    expect(series).toMatchObject({ extractor: 'madara', series: 'One Piece' });
    expect(series!.chapters.map((c) => c.chapter)).toEqual(['1100', '1100.5', '1101']);
  });

  it('loads the chapter list when the page fetches it later', async () => {
    const fetch = vi.fn(async () => new Response(fixture('madara-series.html')));
    vi.stubGlobal('fetch', fetch);
    const page = htmlDocument(
      '<body class="wp-manga-page"><div class="post-title"><h1>One Piece</h1></div><div id="manga-chapters-holder" data-id="1872"></div></body>',
    );
    const result = await scanDocument(MADARA_SERIES, page, options, routes({}));
    expect(fetch).toHaveBeenCalledWith(`${MADARA_SERIES}ajax/chapters/`, expect.objectContaining({ method: 'POST' }));
    expect(result.series?.chapters).toHaveLength(3);
  });

  it('resolves a listed chapter in list mode and keeps the listing name', async () => {
    const { series } = await scan(MADARA_SERIES, 'madara-series.html');
    const stub = chapterStub({ ...series!, series: 'One Piece (Official)' }, series!.chapters[0]!);
    const fetchDocument = vi.fn(async () => doc('madara-chapter.html'));
    const gallery = await madara.resolve!(stub, { fetchJson: notUsed, fetchDocument });
    expect(fetchDocument).toHaveBeenCalledWith(`${stub.sourceUrl}?style=list`);
    expect(gallery).toMatchObject({ series: 'One Piece (Official)', chapter: '1100', sourceUrl: stub.sourceUrl });
    expect(gallery.pages).toHaveLength(3);
  });

  it('falls back to the generic picker when the reader has no images', async () => {
    const page = htmlDocument('<body class="wp-manga-page"><div class="reading-content"><p>Text chapter</p></div></body>');
    const result = await scanDocument(MADARA_CHAPTER, page, options, routes({}));
    expect(result.gallery?.extractor).toBe('generic');
    expect(result.warning).toMatch(/^madara: No chapter images found/);
  });
});

describe('themesia', () => {
  it('reads pages from ts_reader.run, with other servers as fallbacks', async () => {
    const { gallery, warning } = await scan(THEMESIA_CHAPTER, 'themesia-chapter.html');
    expect(warning).toBeUndefined();
    expect(gallery).toMatchObject({
      extractor: 'themesia',
      site: 'komikstation',
      series: 'Suna Mahou',
      chapter: '21',
      referer: 'https://komikstation.org/',
    });
    expect(gallery!.pages).toEqual([
      { url: 'https://img.klikcdn.com/data-manga/21/001.jpg', fallbacks: ['https://mirror.example/21/001.jpg'] },
      { url: 'https://img.klikcdn.com/data-manga/21/002.png', fallbacks: ['https://mirror.example/21/002.png'] },
    ]);
  });

  it('lists chapters on the series page', async () => {
    const { series } = await scan(THEMESIA_SERIES, 'themesia-series.html');
    expect(series).toMatchObject({ extractor: 'themesia', series: 'Suna Mahou' });
    expect(series!.chapters.map((c) => [c.chapter, c.name])).toEqual([
      ['20', 'Chapter 20'],
      ['20.5', 'Chapter 20.5'],
      ['21', 'Chapter 21'],
    ]);
  });

  it('resolves a listed chapter from its page', async () => {
    const { series } = await scan(THEMESIA_SERIES, 'themesia-series.html');
    const stub = chapterStub(series!, series!.chapters[2]!);
    const gallery = await themesia.resolve!(stub, { fetchJson: notUsed, fetchDocument: async () => doc('themesia-chapter.html') });
    expect(gallery).toMatchObject({ extractor: 'themesia', series: 'Suna Mahou', chapter: '21' });
    expect(gallery.pages).toHaveLength(2);
  });
});

describe('pageMeta', () => {
  const page = (head: string, body = '') => htmlDocument(`<html><head>${head}</head><body>${body}</body></html>`);

  it.each([
    ['Solo Leveling Chapter 12', { series: 'Solo Leveling', chapter: '12' }],
    ['Tower of God - Ep. 5', { series: 'Tower of God', chapter: '5' }],
    ['Berserk Ch.164.5: The Fall', { series: 'Berserk', chapter: '164.5' }],
    ['Chapter 7', { series: undefined, chapter: '7' }],
  ])('splits "%s"', (title, expected) => {
    expect(splitChapter(title)).toEqual(expected);
  });

  it('strips the site name from either end', () => {
    expect(stripSiteName('Mount Fuji - Wikipedia', ['wikipedia'])).toBe('Mount Fuji');
    expect(stripSiteName('KomikStation | Suna Mahou', ['komikstation'])).toBe('Suna Mahou');
    expect(stripSiteName('Spider-Man - Home', ['example'])).toBe('Spider-Man - Home');
  });

  it('takes the series from the breadcrumb before the chapter', () => {
    const d = page(
      '<title>Read Manga One Piece - Chapter 1100</title>',
      '<ol class="breadcrumb"><li><a href="/">Home</a></li><li><a href="/manga/one-piece/">One Piece</a></li><li>Chapter 1100</li></ol>',
    );
    expect(pageMeta(d, new URL('https://reader.example/manga/one-piece/chapter-1100/'))).toEqual({ series: 'One Piece', chapter: '1100' });
  });

  it('uses og:title and drops the site name', () => {
    const d = page('<title>Ignored</title><meta property="og:title" content="Mount Fuji - Wikipedia">');
    expect(pageMeta(d, new URL('https://en.wikipedia.org/wiki/Mount_Fuji'))).toEqual({ series: 'Mount Fuji' });
  });

  it('ignores breadcrumbs of pages that are not chapters', () => {
    const d = page('<title>My Trip - Blog</title>', '<nav aria-label="Breadcrumb"><a href="/">Home</a><a href="/travel/">Travel</a></nav>');
    expect(pageMeta(d, new URL('https://blog.example/travel/my-trip'))).toEqual({ series: 'My Trip' });
  });

  it('falls back to the host name', () => {
    expect(pageMeta(page(''), new URL('https://img.example/'))).toEqual({ series: 'img.example' });
  });
});
