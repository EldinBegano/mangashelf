import { describe, expect, it } from 'vitest';
import { cutRows, isStrip, pieceNames, rowScores } from '../lib/strips';

/** RGBA pixels: rows listed as 'gap' (flat white) or 'art' (noisy). */
function strip(width: number, rows: Array<'gap' | 'art'>): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * rows.length * 4);
  rows.forEach((kind, y) => {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const v = kind === 'gap' ? 255 : (x * 37 + y * 11) % 256;
      data[o] = data[o + 1] = data[o + 2] = v;
      data[o + 3] = 255;
    }
  });
  return data;
}

describe('isStrip', () => {
  it.each([
    [800, 14000, true],
    [800, 2000, true],
    [800, 1999, false],
    [1200, 800, false],
    [0, 100, false],
  ])('%i×%i → %s', (w, h, expected) => expect(isStrip(w, h)).toBe(expected));
});

describe('rowScores', () => {
  it('is 0 for a flat row and high for a busy one', () => {
    const scores = rowScores(strip(40, ['gap', 'art']), 40, 2);
    expect(scores[0]).toBe(0);
    expect(scores[1]).toBeGreaterThan(10);
  });

  it('ignores compression noise but counts a thin outline', () => {
    const W = 100;
    const data = new Uint8ClampedArray(W * 2 * 4).fill(255);
    for (let x = 0; x < W; x++) data[x * 4] = data[x * 4 + 1] = data[x * 4 + 2] = 250 - (x % 5); // noisy white
    for (const x of [10, 11, 90, 91]) data[(W + x) * 4] = data[(W + x) * 4 + 1] = data[(W + x) * 4 + 2] = 0; // bubble edges
    const scores = rowScores(data, W, 2);
    expect(scores[0]).toBe(0);
    expect(scores[1]).toBe(4);
  });
});

describe('cutRows', () => {
  const W = 100; // pieces aim for 150 rows, ±45

  it('covers the whole strip without gaps or overlaps', () => {
    const rows = cutRows(new Float32Array(1000).fill(10), W, 1000);
    expect(rows[0]![0]).toBe(0);
    expect(rows.at(-1)![1]).toBe(1000);
    for (let i = 1; i < rows.length; i++) expect(rows[i]![0]).toBe(rows[i - 1]![1]);
    for (const [a, b] of rows.slice(0, -1)) expect(b - a).toBe(150);
  });

  it('moves a cut into the gap between panels', () => {
    // Art everywhere except a gutter at rows 180–195, inside the window (105–195) of the first cut.
    const kinds = Array.from({ length: 600 }, (_, y) => (y >= 180 && y < 196 ? 'gap' : 'art') as 'gap' | 'art');
    const rows = cutRows(rowScores(strip(W, kinds), W, 600), W, 600);
    expect(rows[0]![1]).toBeGreaterThanOrEqual(184);
    expect(rows[0]![1]).toBeLessThanOrEqual(191);
  });

  it('ignores a gutter outside the window', () => {
    const kinds = Array.from({ length: 600 }, (_, y) => (y >= 20 && y < 40 ? 'gap' : 'art') as 'gap' | 'art');
    const rows = cutRows(rowScores(strip(W, kinds), W, 600), W, 600);
    expect(rows[0]![1]).toBeGreaterThanOrEqual(105);
  });

  it('looks further for a gap rather than slicing a tall panel', () => {
    // One tall panel from 0 to 260, then a gutter: outside the usual window (105–195), inside the wide one.
    const kinds = Array.from({ length: 600 }, (_, y) => (y >= 260 && y < 280 ? 'gap' : 'art') as 'gap' | 'art');
    const rows = cutRows(rowScores(strip(W, kinds), W, 600), W, 600);
    expect(rows[0]![1]).toBeGreaterThanOrEqual(264);
    expect(rows[0]![1]).toBeLessThanOrEqual(275);
  });

  it('cuts through art when there is no gap anywhere near', () => {
    const rows = cutRows(rowScores(strip(W, Array(600).fill('art')), W, 600), W, 600);
    expect(rows.length).toBeGreaterThan(2);
    expect(rows.at(-1)![1]).toBe(600);
  });

  it('keeps a strip that fits one page whole', () => {
    expect(cutRows(new Float32Array(190).fill(0), W, 190)).toEqual([[0, 190]]);
  });
});

describe('pieceNames', () => {
  it('numbers pieces after the page stem', () => {
    expect(pieceNames('002', 3)).toEqual(['002-01', '002-02', '002-03']);
    expect(pieceNames('002', 120)[0]).toBe('002-001');
  });
});
