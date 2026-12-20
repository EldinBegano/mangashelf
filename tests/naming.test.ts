import { describe, expect, it } from 'vitest';
import { chapterLabel, extensionFor, folderPath, imageSize, ownsFolder, pageNames, sanitizeSegment, seriesFolderPath, sniffImage, stemFromUrl } from '../lib/naming';
import type { Gallery } from '../lib/types';

const gallery = (patch: Partial<Gallery> = {}): Gallery => ({
  extractor: 'mangadex',
  site: 'mangadex',
  series: 'Lost Man',
  sourceUrl: 'https://mangadex.org/chapter/x',
  pages: [],
  ...patch,
});

describe('sanitizeSegment', () => {
  it.each([
    ['Re:Zero / Part 2?', 'Re_Zero _ Part 2_'],
    ['  many   spaces  ', 'many spaces'],
    ['...hidden', 'hidden'],
    ['trailing dots...', 'trailing dots'],
    ['CON', '_CON'],
    ['', '_'],
    ['a'.repeat(200), 'a'.repeat(120)],
  ])('%j → %j', (input, out) => {
    expect(sanitizeSegment(input)).toBe(out);
  });
});

describe('chapterLabel', () => {
  it('combines volume, chapter and title', () => {
    expect(chapterLabel({ volume: '13', chapter: '123', title: 'The Good Old Days...' })).toBe(
      'Vol.13 Ch.123 - The Good Old Days...',
    );
    expect(chapterLabel({ chapter: '5' })).toBe('Ch.5');
    expect(chapterLabel({ title: 'Oneshot' })).toBe('Oneshot');
    expect(chapterLabel({})).toBe('');
  });
});

describe('folderPath', () => {
  it('fills the template and sanitizes each segment', () => {
    const g = gallery({ volume: '13', chapter: '123', title: 'The Good Old Days...' });
    expect(folderPath('mangashelf', '{site}/{series}/{chapter}', g)).toBe(
      'mangashelf/mangadex/Lost Man/Vol.13 Ch.123 - The Good Old Days',
    );
  });

  it('drops empty segments', () => {
    const g = gallery({ site: 'example', series: 'Re:Zero' });
    expect(folderPath('mangashelf', '{site}/{series}/{chapter}', g)).toBe('mangashelf/example/Re_Zero');
  });

  it('fills volume, number, language and group tokens', () => {
    const g = gallery({ volume: '2', chapter: '13', language: 'en', groups: ['Alpha', 'Beta'] });
    expect(folderPath('', '{series}/Vol.{volume} Ch.{number} [{lang}] ({group})', g)).toBe(
      'Lost Man/Vol.2 Ch.13 [en] (Alpha, Beta)',
    );
  });

  it('pads the leading digits of a token', () => {
    expect(folderPath('', '{number:000}', gallery({ chapter: '7' }))).toBe('007');
    expect(folderPath('', '{number:000}', gallery({ chapter: '7.5' }))).toBe('007.5');
    expect(folderPath('', '{number:00}', gallery({ chapter: '1234' }))).toBe('1234');
    expect(folderPath('', '{volume:00} {number:000}', gallery({ volume: '3', chapter: 'Extra' }))).toBe('03 Extra');
  });

  it('drops a segment whose tokens are all missing', () => {
    expect(folderPath('', '{series}/{group}/{number:000}', gallery({ chapter: '1' }))).toBe('Lost Man/001');
  });

  it('allows a nested or empty base folder', () => {
    expect(folderPath('comics/manga/', '{series}', gallery())).toBe('comics/manga/Lost Man');
    expect(folderPath('', '{series}', gallery())).toBe('Lost Man');
  });
});

describe('ownsFolder', () => {
  const chapter = { extractor: 'mangadex', chapter: '12' };

  it.each([
    ['{site}/{series}/{chapter}', chapter, true],
    ['{series}/{number:000}', chapter, true],
    ['{site}/{series}', chapter, false],
    ['{site}/{series}/{chapter}', { extractor: 'generic', chapter: '12' }, false],
    ['{site}/{series}/{chapter}', { extractor: 'mangadex', chapter: undefined }, false],
  ])('%s, %o → %s', (template, g, expected) => {
    expect(ownsFolder(template, g)).toBe(expected);
  });
});

describe('seriesFolderPath', () => {
  it.each([
    ['{site}/{series}/{chapter}', 'mangashelf/mangadex/Lost Man'],
    ['{series} [{lang}]/{number:000}', 'mangashelf/Lost Man [en]'],
    ['{site}/{series}', undefined],
    ['{site}/{series} - {chapter}', undefined],
    ['{site}/{chapter}', undefined],
  ])('%s → %s', (template, expected) => {
    expect(seriesFolderPath('mangashelf', template, gallery({ language: 'en', chapter: '1' }))).toBe(expected);
  });

  it('has no series folder for the generic picker', () => {
    expect(seriesFolderPath('mangashelf', '{site}/{series}/{chapter}', gallery({ extractor: 'generic' }))).toBeUndefined();
  });
});

describe('pageNames', () => {
  it('pads to at least three digits', () => {
    expect(pageNames(3)).toEqual(['001', '002', '003']);
    expect(pageNames(1200)[0]).toBe('0001');
  });
});

describe('extensionFor', () => {
  it('prefers the content type, then the URL', () => {
    expect(extensionFor('image/webp; charset=binary', 'https://x/a.jpg')).toBe('webp');
    expect(extensionFor('application/octet-stream', 'https://x/a.JPEG?v=1')).toBe('jpg');
    expect(extensionFor(null, 'https://x/a.png')).toBe('png');
    expect(extensionFor(null, 'https://x/image')).toBe('jpg');
  });
});

describe('sniffImage', () => {
  const bytes = (...parts: Array<number[] | string>) =>
    new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));

  it.each([
    [bytes([0xff, 0xd8, 0xff, 0xe0]), 'jpg'],
    [bytes([0x89], 'PNG', [0x0d, 0x0a]), 'png'],
    [bytes('GIF89a'), 'gif'],
    [bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '), 'webp'],
    [bytes([0, 0, 0, 0x1c], 'ftypavif'), 'avif'],
  ])('detects %#', (data, ext) => {
    expect(sniffImage(data)?.ext).toBe(ext);
  });

  it('returns nothing for unknown data', () => {
    expect(sniffImage(bytes('<html>'))).toBeUndefined();
  });
});

describe('stemFromUrl', () => {
  it('uses the decoded last path segment without extension', () => {
    expect(stemFromUrl('https://x/img/My%20Pic.png?w=1')).toBe('My Pic');
  });
});

describe('imageSize', () => {
  const bytes = (...parts: Array<string | number[]>) =>
    new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
  const be32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

  it('reads PNG', () => {
    expect(imageSize(bytes([0x89], 'PNG\r\n\x1a\n', be32(13), 'IHDR', be32(800), be32(14000)))).toEqual({ width: 800, height: 14000 });
  });

  it('reads GIF', () => {
    expect(imageSize(bytes('GIF89a', [0x20, 0x03, 0x58, 0x02]))).toEqual({ width: 800, height: 600 });
  });

  it('reads lossy WebP', () => {
    const b = bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ', Array(10).fill(0), [0x20, 0x03, 0xb0, 0x36]);
    expect(imageSize(b)).toEqual({ width: 800, height: 14000 });
  });

  it('reads extended WebP', () => {
    const b = bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8X', Array(8).fill(0), [0x1f, 0x03, 0, 0xaf, 0x36, 0]);
    expect(imageSize(b)).toEqual({ width: 800, height: 14000 });
  });

  it('reads JPEG past other segments and fill bytes', () => {
    const b = bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xff, 0xc0, 0, 17, 8, 0x36, 0xb0, 0x03, 0x20, 3], Array(12).fill(0));
    expect(imageSize(b)).toEqual({ width: 800, height: 14000 });
  });

  it('gives up on a broken JPEG instead of looping', () => {
    expect(imageSize(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0], Array(20).fill(0)))).toBeUndefined();
    expect(imageSize(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0x12, 0x34], Array(20).fill(0)))).toBeUndefined();
  });

  it('is undefined for unknown data', () => {
    expect(imageSize(new Uint8Array(40))).toBeUndefined();
  });
});
