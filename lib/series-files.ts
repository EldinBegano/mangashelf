import { fetchImage } from './fetch-image';
import type { Gallery } from './types';

/** Mihon's local-source status codes. */
const MIHON_STATUS: Record<NonNullable<Gallery['status']>, string> = {
  ongoing: '1',
  completed: '2',
  cancelled: '5',
  hiatus: '6',
};

/** details.json in Mihon's local-source format. */
export function detailsJson(g: Gallery): string {
  const genre = [...(g.genres ?? []), ...(g.tags ?? [])];
  return JSON.stringify(
    {
      title: g.series,
      author: g.writers?.join(', ') || undefined,
      artist: g.artists?.join(', ') || undefined,
      description: g.summary,
      genre: genre.length ? genre : undefined,
      status: g.status ? MIHON_STATUS[g.status] : '0',
    },
    null,
    2,
  );
}

/** Series folders this context already wrote or found, so a queued series checks once. */
const handled = new Set<string>();

/**
 * Write cover and details.json once per series folder, for Mihon's local source and Kavita.
 * Skipped when details.json is already there.
 */
export async function writeSeriesFiles(
  g: Gallery,
  folder: string,
  hasFile: (filename: string) => Promise<boolean>,
  save: (blob: Blob, filename: string) => Promise<unknown>,
): Promise<void> {
  if (handled.has(folder)) return;
  handled.add(folder);
  try {
    if (await hasFile(`${folder}/details.json`)) return;
    if (g.cover) {
      const cover = await fetchImage([g.cover]);
      await save(new Blob([cover.data], { type: cover.type }), `${folder}/cover.${cover.ext}`);
    }
    await save(new Blob([detailsJson(g)], { type: 'application/json' }), `${folder}/details.json`);
  } catch (err) {
    handled.delete(folder);
    throw err;
  }
}
