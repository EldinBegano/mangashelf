# Supported sites

Last checked: 2026-12-06. Sites change often, so a site that works today can break later.

## Full support

mangashelf knows these sites and reads the series name, chapter number and every page
directly.

| Site | Pages to open |
|---|---|
| [MangaDex](https://mangadex.org) | Chapter pages (`/chapter/…`), series pages (`/title/…`) |
| [Saiyanmanga](https://www.saiyanmanga.com) (Manganato's current home; also manganato.gg, natomanga.com) | Chapter pages (`/manga/<name>/chapter-<n>`), series pages (`/manga/<name>`) |
| [Manganami](https://www.manganami.com) | Chapter and series pages |
| [MangaKakalot](https://www.kakamanga.com) (also mangakakalot.gg) | Chapter and series pages |
| [MangaNelo](https://www.nelomanga.net) | Chapter and series pages |
| [Asura Scans](https://asurascans.com) | Chapter pages (`/comics/<name>/chapter/<n>`), series pages (`/comics/<name>`). Scrambled pages are put back together. Chapters locked for subscribers are left out. |
| Sites on the Madara WordPress theme, e.g. [MangaRead](https://www.mangaread.org) | Chapter and series pages. Recognized by the page itself, on any address. |
| Sites on the Themesia MangaReader/MangaStream themes, e.g. [KomikStation](https://komikstation.org) | Chapter and series pages. Recognized by the page itself, on any address. |

On a series page the popup lists the chapters to download instead of page images.

## Works with the image picker

No dedicated support, but the generic picker finds the chapter's images and pre-selects
them. Other images on the page (covers, banners) are listed but left unticked.

| Site | Notes |
|---|---|
| [Webtoons](https://www.webtoons.com) | Episode pages |
| [Weeb Central](https://weebcentral.com) | Chapter pages |
| [Imgur](https://imgur.com) | Pictures only, not videos or GIFs. For long albums, use **Scroll & rescan**. |
| [Wikipedia](https://www.wikipedia.org) | Article images |

## Partial

| Site | Problem |
|---|---|
| [MangaFire](https://mangafire.to) | Page-by-page reader: only the few pages near the current one are found. |

## Not supported

| Site | Why |
|---|---|
| [MANGA Plus](https://mangaplus.shueisha.co.jp) | Pages are encrypted and only decoded inside the reader. |

## Any other site

Open the page and click the mangashelf icon. If the pictures are ordinary images on the
page, they show up in the picker. It won't work when:

- the reader shows one page per link (you click "next" for every page)
- pages are drawn on a canvas, cut into scrambled tiles, or encrypted
- pages only appear after logging in and you aren't logged in
