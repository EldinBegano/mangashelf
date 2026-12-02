import type { FetchedImage } from './fetch-image';
import { sniffImage } from './naming';

/**
 * Webtoon sites (Asura and others) serve a chapter as a few strips like 800×14000 px. Viewers that
 * show one page at a time shrink such a strip to fit the screen, and the text becomes unreadable.
 * Strips are cut into pages about as tall as a phone screen is to its width, with the cuts placed in
 * the calm rows between panels (white or black gutters) so speech bubbles stay whole.
 */

/** Images at least this many times taller than wide are strips. */
export const STRIP_RATIO = 2.5;
/** Pieces aim for this height relative to the width (800 px wide → 1200 px tall). */
const PIECE_RATIO = 1.5;
/** A cut may move this far (as a share of the target height) to find a gap between panels. */
const WINDOW = 0.3;
/** Rows around a cut that must be calm too: a one-row line inside a panel isn't a gap. */
const BAND = 4;
/** Browsers refuse canvases taller than this. */
const MAX_CANVAS = 32_000;

export const isStrip = (width: number, height: number) => width > 0 && height >= width * STRIP_RATIO;

/** A pixel this far from its row's average brightness is ink (compression noise stays below it). */
const INK = 32;

/**
 * How busy each row is: how many of its pixels are ink, i.e. stand out from the row's average
 * brightness. 0 for a gutter between panels, even with compression noise; a row through a speech
 * bubble still counts the bubble's outline. Every pixel is read, so thin outlines aren't missed.
 */
export function rowScores(data: Uint8ClampedArray | Uint8Array, width: number, height: number): Float32Array {
  const scores = new Float32Array(height);
  const lum = new Float32Array(width);
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const l = 0.299 * data[o]! + 0.587 * data[o + 1]! + 0.114 * data[o + 2]!;
      lum[x] = l;
      sum += l;
    }
    const mean = sum / width;
    let ink = 0;
    for (let x = 0; x < width; x++) if (Math.abs(lum[x]! - mean) > INK) ink++;
    scores[y] = ink;
  }
  return scores;
}

/** Rows with ink in at most this share of their pixels count as a gap (faint noise, a thin border). */
const CALM = 0.03;
/** When the usual window has no gap, look this far (shares of the target height) for one. */
const WIDE: [number, number] = [0.5, 2];

/**
 * Where to cut a strip: `[top, bottom)` row ranges covering it. Each cut goes to a gap between
 * panels (a calm band of rows) within WINDOW of the target height, nearest the target. Without one
 * there, it looks for a gap in the WIDE range, so a tall panel becomes one taller page instead of
 * being sliced; only when that fails too does it cut through the calmest row it found.
 */
export function cutRows(scores: ArrayLike<number>, width: number, height: number): Array<[number, number]> {
  const target = Math.round(width * PIECE_RATIO);
  const slack = Math.round(target * WINDOW);
  const calm = width * CALM;
  const band = (y: number) => {
    let worst = 0;
    for (let r = Math.max(0, y - BAND); r <= Math.min(height - 1, y + BAND); r++) worst = Math.max(worst, scores[r]!);
    return worst;
  };
  /** The calmest row in [lo, hi], nearest `aim` among equals. */
  const calmest = (lo: number, hi: number, aim: number) => {
    let best = aim;
    let bestScore = Infinity;
    for (let y = lo; y <= hi; y++) {
      const score = Math.max(band(y), calm); // every gap is as good as any other: nearest wins
      if (score < bestScore || (score === bestScore && Math.abs(y - aim) < Math.abs(best - aim))) {
        best = y;
        bestScore = score;
      }
    }
    return { y: best, gap: bestScore <= calm };
  };
  const pieces: Array<[number, number]> = [];
  let top = 0;
  while (height - top > target + slack) {
    const aim = top + target;
    let cut = calmest(aim - slack, aim + slack, aim);
    if (!cut.gap) {
      const wide = calmest(top + Math.round(target * WIDE[0]), Math.min(height - 1, top + Math.round(target * WIDE[1])), aim);
      if (wide.gap) cut = wide;
    }
    if (height - cut.y <= Math.round(target * WIDE[0])) break; // too little left over: last piece runs to the end
    pieces.push([top, cut.y]);
    top = cut.y;
  }
  pieces.push([top, height]);
  return pieces;
}

/**
 * The image cut into pages, or undefined when it isn't a strip (or can't be cut here) and should be
 * saved as it is. Pieces are WebP, or PNG where the browser can't encode WebP.
 */
export async function splitStrip(image: FetchedImage): Promise<FetchedImage[] | undefined> {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return undefined;
  const bitmap = await createImageBitmap(new Blob([image.data], { type: image.type }));
  try {
    const { width, height } = bitmap;
    if (!isStrip(width, height) || height > MAX_CANVAS) return undefined;
    const full = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    if (!full) return undefined;
    full.drawImage(bitmap, 0, 0);
    const rows = cutRows(rowScores(full.getImageData(0, 0, width, height).data, width, height), width, height);
    if (rows.length < 2) return undefined;
    const pieces: FetchedImage[] = [];
    for (const [top, bottom] of rows) {
      const canvas = new OffscreenCanvas(width, bottom - top);
      canvas.getContext('2d')!.drawImage(bitmap, 0, top, width, bottom - top, 0, 0, width, bottom - top);
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.95 });
      const data = new Uint8Array(await blob.arrayBuffer());
      pieces.push({ data, ...(sniffImage(data) ?? { type: 'image/png', ext: 'png' }) });
    }
    return pieces;
  } finally {
    bitmap.close();
  }
}

/** Name stems for a strip's pieces: "002-01", "002-02", … */
export function pieceNames(stem: string, count: number): string[] {
  const width = Math.max(2, String(count).length);
  return Array.from({ length: count }, (_, i) => `${stem}-${String(i + 1).padStart(width, '0')}`);
}
