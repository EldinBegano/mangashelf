<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';
  import { chapterStub } from '@/lib/extractors';
  import { chapterKey, downloadedKeys } from '@/lib/history';
  import { chapterLabel } from '@/lib/naming';
  import type { ChapterRef, SaveFormat, SeriesListing } from '@/lib/types';

  interface Props {
    series: SeriesListing;
    /** Private window: the history isn't read. */
    incognito: boolean;
    format: SaveFormat;
    onFormat(format: SaveFormat): void;
    onLanguage(language: string): void;
    onDownload(chapters: ChapterRef[]): Promise<void>;
  }

  let { series, incognito, format, onFormat, onLanguage, onDownload }: Props = $props();

  const keys = $derived(series.chapters.map((c) => chapterKey(chapterStub(series, c))));
  let downloaded = $state<ReadonlySet<string>>(new Set());
  const selected = new SvelteSet<number>();
  let anchor: number | undefined;
  let from = $state('');
  let to = $state('');
  let busy = $state(false);

  const chosen = $derived(series.chapters.flatMap((c, i) => (selected.has(i) ? [c] : [])));

  $effect(() => {
    const wanted = keys;
    selected.clear();
    anchor = undefined;
    if (incognito) return;
    downloadedKeys(wanted)
      .then((found) => {
        if (wanted === keys) downloaded = found;
      })
      .catch(() => {});
  });

  function label(c: ChapterRef): string {
    return chapterLabel(c) || c.name || 'Oneshot';
  }

  function toggle(index: number, event: MouseEvent) {
    if (event.shiftKey && anchor !== undefined) {
      const [a, b] = [anchor, index].sort((x, y) => x - y) as [number, number];
      const on = !selected.has(index);
      for (let i = a; i <= b; i++) on ? selected.add(i) : selected.delete(i);
    } else {
      selected.has(index) ? selected.delete(index) : selected.add(index);
    }
    anchor = index;
  }

  function selectAll(on: boolean) {
    selected.clear();
    if (on) for (const i of series.chapters.keys()) selected.add(i);
  }

  /**
   * Chapters not downloaded yet. When groups released the same chapter, the first listed is
   * picked, and none of them if any version is downloaded.
   */
  function selectNew() {
    selected.clear();
    const have = new Set(series.chapters.flatMap((c, i) => (downloaded.has(keys[i]!) && c.chapter ? [c.chapter] : [])));
    const seen = new Set<string>();
    series.chapters.forEach((c, i) => {
      if (downloaded.has(keys[i]!)) return;
      if (c.chapter) {
        if (have.has(c.chapter) || seen.has(c.chapter)) return;
        seen.add(c.chapter);
      }
      selected.add(i);
    });
  }

  /** Chapters numbered from…to (either end open), one version each. */
  function selectRange() {
    const lo = from.trim() ? parseFloat(from) : -Infinity;
    const hi = to.trim() ? parseFloat(to) : Infinity;
    if (Number.isNaN(lo) || Number.isNaN(hi)) return;
    selected.clear();
    const seen = new Set<string>();
    series.chapters.forEach((c, i) => {
      const n = c.chapter ? parseFloat(c.chapter) : NaN;
      if (Number.isNaN(n) || n < lo || n > hi || seen.has(c.chapter!)) return;
      seen.add(c.chapter!);
      selected.add(i);
    });
  }

  async function download() {
    busy = true;
    try {
      await onDownload(chosen);
      selected.clear();
    } finally {
      busy = false;
    }
  }
</script>

<div class="toolbar">
  <button onclick={() => selectAll(true)}>All</button>
  <button onclick={() => selectAll(false)}>None</button>
  {#if !incognito}
    <button onclick={selectNew} title="Chapters not downloaded yet, one version of each">New</button>
  {/if}
  <span class="count">{chosen.length} / {series.chapters.length}</span>
</div>
<form class="toolbar" onsubmit={(e) => { e.preventDefault(); selectRange(); }}>
  <label>Ch. <input inputmode="decimal" placeholder="from" bind:value={from} /></label>
  <label>– <input inputmode="decimal" placeholder="to" bind:value={to} /></label>
  <button type="submit" title="Select chapters numbered in this range, one version of each">Select</button>
  {#if series.languages && series.languages.length > 1}
    <select class="lang" value={series.language} onchange={(e) => onLanguage(e.currentTarget.value)} title="Chapter language">
      {#each series.languages as lang}<option value={lang}>{lang}</option>{/each}
    </select>
  {/if}
</form>

{#if series.chapters.length === 0}
  <p class="status">No chapters to download{series.language ? ` in ${series.language}` : ''}.</p>
{:else}
  <ul class="chapters">
    {#each series.chapters as chapter, i (keys[i])}
      <li>
        <button class="row" class:on={selected.has(i)} onclick={(e) => toggle(i, e)}>
          <span class="box">{selected.has(i) ? '☑' : '☐'}</span>
          <span class="name" title={chapter.name ?? label(chapter)}>{label(chapter)}</span>
          {#if chapter.groups?.length}<span class="extra" title={chapter.groups.join(', ')}>{chapter.groups.join(', ')}</span>{/if}
          {#if chapter.pageCount}<span class="extra">{chapter.pageCount}p</span>{/if}
          {#if downloaded.has(keys[i]!)}<span class="done" title="Already downloaded">✓</span>{/if}
        </button>
      </li>
    {/each}
  </ul>
{/if}

<footer>
  <div class="segmented" role="radiogroup" aria-label="Save as">
    {#each ['folder', 'zip', 'cbz'] as const as f}
      <button class:on={format === f} role="radio" aria-checked={format === f} onclick={() => onFormat(f)}>
        {f === 'folder' ? 'Folder' : f.toUpperCase()}
      </button>
    {/each}
  </div>
  <button class="primary" disabled={chosen.length === 0 || busy} onclick={download}>
    Download {chosen.length} chapter{chosen.length === 1 ? '' : 's'}
  </button>
</footer>

<style>
  .toolbar {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .toolbar input {
    width: 56px;
  }
  .count,
  .status,
  .extra {
    color: var(--muted);
  }
  .count,
  .lang {
    margin-left: auto;
  }
  .chapters {
    list-style: none;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    min-height: 120px;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 3px 8px;
    border: none;
    border-radius: 0;
    background: none;
    text-align: left;
  }
  .row:hover {
    background: var(--panel);
  }
  .row.on .box {
    color: var(--accent);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .extra {
    max-width: 110px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 11px;
  }
  .done {
    color: var(--ok);
  }
  footer {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  footer .primary {
    margin-left: auto;
  }
  .segmented {
    display: inline-flex;
  }
  .segmented button {
    border-radius: 0;
  }
  .segmented button:first-child {
    border-radius: 6px 0 0 6px;
  }
  .segmented button:last-child {
    border-radius: 0 6px 6px 0;
  }
  .segmented button.on {
    background: var(--fg);
    color: var(--bg);
  }
</style>
