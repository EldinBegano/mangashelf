/**
 * Series name and chapter number of a page no site adapter knows, read from what most sites
 * publish for search engines: Open Graph tags, JSON-LD and breadcrumbs, then the page title.
 */

export interface PageMeta {
  series: string;
  chapter?: string;
}

interface Crumb {
  name: string;
  href?: string;
}

/** "Chapter 12", "Ch. 12.5", "Episode 3", "Ep 3" and the text before it. */
const CHAPTER = /^(.*?)[\s,:;|–—-]*\b(?:chapter|chap|ch|episode|ep)\b\.?\s*#?\s*(\d+(?:\.\d+)?)\b/i;
const SEPARATOR = /\s+(?:[-|–—·•»:]|::)\s+/;

const clean = (s: string | null | undefined) => s?.replace(/\s+/g, ' ').trim() ?? '';
const meta = (doc: Document, name: string) =>
  clean(doc.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute('content'));

/** Every object in the page's JSON-LD, `@graph` members included. */
export function jsonLd(doc: Document): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const visit = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object') {
      const obj = v as Record<string, unknown>;
      out.push(obj);
      if (obj['@graph']) visit(obj['@graph']);
    }
  };
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      visit(JSON.parse(script.textContent ?? ''));
    } catch {
      // Broken JSON-LD is common; skip it.
    }
  }
  return out;
}

const isType = (obj: Record<string, unknown>, type: string) =>
  ([] as unknown[]).concat(obj['@type']).some((t) => typeof t === 'string' && t === type);

/** Names the site goes by, to strip from titles ("Chapter 5 - KomikStation"). */
function siteNames(doc: Document, url: URL): string[] {
  const names = [meta(doc, 'og:site_name'), meta(doc, 'application-name')];
  for (const obj of jsonLd(doc)) if (isType(obj, 'WebSite') && typeof obj.name === 'string') names.push(clean(obj.name));
  // "en.wikipedia.org" → "wikipedia"; short labels like "en" or "co" would match too much.
  names.push(...url.hostname.split('.').slice(0, -1).filter((l) => l.length >= 4 && l !== 'www'));
  return names.filter(Boolean).map((n) => n.toLowerCase());
}

/** A title without a leading or trailing "Site Name" part. */
export function stripSiteName(title: string, names: string[]): string {
  const parts = title.split(SEPARATOR);
  const isSite = (part: string) => {
    const p = part.toLowerCase().replace(/\s+/g, '');
    return names.some((n) => {
      const name = n.replace(/\s+/g, '');
      return p === name || (name.length >= 4 && p.includes(name)) || (p.length >= 4 && name.includes(p));
    });
  };
  while (parts.length > 1 && isSite(parts[parts.length - 1]!)) parts.pop();
  while (parts.length > 1 && isSite(parts[0]!)) parts.shift();
  return clean(parts.join(' - '));
}

/** Series and chapter number from a title like "Solo Leveling Chapter 12 - Site". */
export function splitChapter(title: string): { series?: string; chapter: string } | undefined {
  const match = CHAPTER.exec(title);
  if (!match) return undefined;
  const series = clean(match[1]).replace(/[\s,:;|–—-]+$/, '');
  return { series: series || undefined, chapter: match[2]! };
}

/** Breadcrumb trail from JSON-LD, else from the page's breadcrumb markup. */
export function breadcrumbs(doc: Document, base: string): Crumb[] {
  for (const obj of jsonLd(doc)) {
    if (!isType(obj, 'BreadcrumbList') || !Array.isArray(obj.itemListElement)) continue;
    const crumbs = (obj.itemListElement as Record<string, unknown>[]).flatMap((li) => {
      const item = li.item as Record<string, unknown> | string | undefined;
      const name = clean((li.name as string) ?? (typeof item === 'object' ? (item?.name as string) : ''));
      const href = typeof item === 'string' ? item : typeof item?.['@id'] === 'string' ? (item['@id'] as string) : undefined;
      return name ? [{ name, href }] : [];
    });
    if (crumbs.length) return crumbs;
  }
  const trail = doc.querySelector(
    '[itemtype*="BreadcrumbList"], nav[aria-label*="breadcrumb" i], .breadcrumb, .breadcrumbs, .c-breadcrumb',
  );
  if (!trail) return [];
  const items = trail.querySelectorAll('li, [itemprop="itemListElement"]');
  const nodes = items.length ? [...items] : [...trail.querySelectorAll('a')];
  return nodes.flatMap((el) => {
    const name = clean(el.textContent);
    const a = el.matches('a') ? el : el.querySelector('a[href]');
    let href: string | undefined;
    try {
      href = a?.getAttribute('href') ? new URL(a.getAttribute('href')!, base).href : undefined;
    } catch {
      href = undefined;
    }
    return name ? [{ name, href }] : [];
  });
}

const samePage = (href: string | undefined, url: URL) => {
  if (!href) return true;
  try {
    const u = new URL(href, url.href);
    return u.origin === url.origin && u.pathname.replace(/\/+$/, '') === url.pathname.replace(/\/+$/, '');
  } catch {
    return false;
  }
};

const isHome = (c: Crumb, url: URL) => /^home$/i.test(c.name) || (!!c.href && samePage(c.href, new URL('/', url)));

/**
 * The series a chapter page belongs to, from its breadcrumbs: the crumb before the chapter
 * ("Home › One Piece › Chapter 1100"). Only when the last crumb is this page or names a chapter.
 */
function seriesCrumb(crumbs: Crumb[], url: URL): { series: string; chapter?: string } | undefined {
  const last = crumbs[crumbs.length - 1];
  if (!last || crumbs.length < 2) return undefined;
  const split = splitChapter(last.name);
  if (!split && !samePage(last.href, url)) return undefined;
  const parent = crumbs[crumbs.length - 2]!;
  if (isHome(parent, url)) return undefined;
  return { series: parent.name, chapter: split?.chapter };
}

export function pageMeta(doc: Document, url: URL): PageMeta {
  const names = siteNames(doc, url);
  const titles = [meta(doc, 'og:title'), clean(doc.title)].filter(Boolean).map((t) => stripSiteName(t, names));
  const split = titles.map(splitChapter).find(Boolean);
  const crumb = seriesCrumb(breadcrumbs(doc, url.href), url);
  const chapter = split?.chapter ?? crumb?.chapter;
  if (chapter) {
    // og:title of a chapter is often just the series ("One Piece").
    const ogSeries = titles[0] && !splitChapter(titles[0]) && meta(doc, 'og:title') ? titles[0] : undefined;
    const series = crumb?.series ?? split?.series ?? ogSeries;
    if (series) return { series, chapter };
  }
  return { series: titles[0] || url.hostname };
}
