# Changelog

## [0.7.0] - 2026-12-20

### Added
- CBZ files list each page's size in ComicInfo.xml, so Komga and Kavita can spot two-page spreads
- Series folders get a cover image (MangaDex) and a `details.json`, so Mihon's local source and Kavita show the cover, description and genres

### Changed
- Pages from MangaDex@Home servers are reported back to MangaDex, as their API rules ask

## [0.6.1] - 2026-12-06

### Added
- Copies from Firefox Add-ons and the Chrome Web Store ask once for a rating, after 5 uses
- Privacy policy page on the website
- Chrome Web Store version, submitted for review (until it's listed, install on Chrome from the Releases page)

## [0.6.0] - 2026-12-06

### Added
- Support for Madara and Themesia sites (MangaRead, KomikStation and many more)

### Changed
- Cleaner series and chapter folder names on other sites

## [0.5.3] - 2026-12-02

### Fixed
- Saiyanmanga series downloads blocked by Cloudflare: chapters are fetched through an open tab of the site
- AMO "unsafe innerHTML" warning

## [0.5.2] - 2026-12-02

### Added
- Webtoon chapters get the `Long Strip` tag in ComicInfo.xml
- Optional setting to split long webtoon strips into pages (off by default)
- Docs: reader settings for webtoon strips

## [0.5.1] - 2026-12-02

### Changed
- Downloading a chapter again replaces its files instead of adding copies like `001 (1).jpg`. Only when every chapter gets its own folder (the default); pages from the image picker on other sites still keep both
- Settings follow you to other computers through Firefox Sync or Chrome sync

## [0.5.0] - 2026-12-02

### Added
- Download a whole series or a range of chapters: on a MangaDex, Manganato-family or Asura Scans series page, the popup lists the chapters with **All**, **New** (not downloaded yet) and a chapter-number range, plus a language picker for MangaDex. Each chapter is queued and fetches its pages when its turn comes
- Support for Saiyanmanga (Manganato's new address), and the site's newer reader layout
- Support for Asura Scans: chapter and series pages, with scrambled pages put back together. Chapters locked for subscribers aren't listed

### Changed
- At most two downloads run at once; the rest wait as **queued** and can be cancelled before they start
- MangaDex page servers are asked for at most 40 chapters a minute, as their API rules require

## [0.4.0] - 2026-11-21

### Added
- Download history: finished chapters are remembered (never ones from private windows). The popup says when the chapter on screen was already downloaded, and the new history page (🕘 in the popup) lists everything by series, with search, show in folder, remove, and JSON export/import

### Changed
- ZIP and CBZ downloads are built page by page as images arrive, using about a third of the memory they did. Firefox no longer freezes the popup while a large chapter is being packed

## [0.3.1] - 2026-10-31

### Added
- More folder template tokens: `{volume}`, `{number}` (chapter number only), `{lang}` and `{group}`. Pad with zeros like `{number:000}` so readers that sort by name keep chapters in order

### Changed
- The popup opens instantly on a page it already scanned, and MangaDex chapters aren't fetched again for 10 minutes
- Pages found by **Scroll & rescan** stay in the list after the popup is closed or the page reloaded
- **Scroll & rescan** stops once it is past the last page image, instead of scrolling for 30 seconds on pages that never end
- Chrome: the background page that runs downloads closes when none are left, freeing its memory

## [0.3.0] - 2026-10-29

### Added
- Cancel a running download, retry one with failed pages (a folder gets just the missing pages; a ZIP/CBZ is rebuilt and replaces the incomplete one), and show a finished download in its folder
- Download progress on the toolbar icon, with a red **!** when a download had failed pages
- Optional notification when a download finishes (turn it on in the settings)
- CBZ files from MangaDex now include authors, artists, summary, genres and tags, scanlation group, age rating and, for finished series, the chapter count

### Fixed
- Korean and Chinese titles from MangaDex opened right to left in comic readers
- A stalled connection could leave a download stuck forever
- Downloads ignored a site's request to slow down and failed sooner than needed
- Long MangaDex downloads failed partway through when page links expired a second time
- Downloads started at the same moment could fail
- The download list could lose entries in Chrome after a while

## [0.2.1] - 2026-10-29

### Fixed
- Files got the wrong extension when a site mislabeled them (e.g. JPEGs saved as `.png`), so comic readers refused to open them

## [0.2.0] - 2026-10-29

### Added
- Automatic updates in Firefox/Floorp; Chrome shows a notice in the popup when a new version is out
- Support for Manganato, Manganami, MangaKakalot and MangaNelo
- List of tested sites (SUPPORTED_SITES.md)

### Changed
- On sites without dedicated support, only the chapter's images are selected by default

### Fixed
- Downloads from private windows showed up in normal windows and in the browser's download history
- Pages that load while scrolling (e.g. Webtoons) were skipped as too small
- Cloudflare check pages in languages other than English weren't recognized

## [0.1.0] - 2026-10-29

First version: MangaDex support, an image picker for any site, and saving as a folder, ZIP or CBZ.
