import type { FetchedImage } from './fetch-image';
import { sniffImage } from './naming';
import type { TileGrid } from './types';

export interface TileMove {
  sx: number;
  sy: number;
  dx: number;
  dy: number;
  w: number;
  h: number;
}

/**
 * Where each tile of a scrambled image goes. Tiles are the image size divided by the grid,
 * rounded down; a leftover strip at the right or bottom edge is dropped, as the site does.
 */
export function tileMoves(width: number, height: number, grid: TileGrid): TileMove[] {
  const w = Math.floor(width / grid.cols);
  const h = Math.floor(height / grid.rows);
  return grid.order.map((dest, i) => ({
    sx: (i % grid.cols) * w,
    sy: Math.floor(i / grid.cols) * h,
    dx: (dest % grid.cols) * w,
    dy: Math.floor(dest / grid.cols) * h,
    w,
    h,
  }));
}

/** Put a scrambled page back together (needs OffscreenCanvas: background page or offscreen document). */
export async function unscramble(image: FetchedImage, grid: TileGrid): Promise<FetchedImage> {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    throw new Error("Scrambled pages can't be reassembled here");
  }
  const bitmap = await createImageBitmap(new Blob([image.data], { type: image.type }));
  try {
    const moves = tileMoves(bitmap.width, bitmap.height, grid);
    const tile = moves[0];
    if (!tile || tile.w === 0 || tile.h === 0) throw new Error('Image is smaller than its tile grid');
    const canvas = new OffscreenCanvas(tile.w * grid.cols, tile.h * grid.rows);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2D canvas available');
    for (const m of moves) ctx.drawImage(bitmap, m.sx, m.sy, m.w, m.h, m.dx, m.dy, m.w, m.h);
    // Browsers that can't encode WebP hand back a PNG instead.
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.95 });
    const data = new Uint8Array(await blob.arrayBuffer());
    return { data, ...(sniffImage(data) ?? { type: 'image/png', ext: 'png' }) };
  } finally {
    bitmap.close();
  }
}
