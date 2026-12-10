![mangashelf: save manga chapters as folders, ZIP or CBZ](.github/banner.svg)

[![Latest release](https://img.shields.io/github/v/release/EldinBegano/mangashelf?color=d6336c&label=release)](https://github.com/EldinBegano/mangashelf/releases/latest)
[![Firefox Add-ons](https://img.shields.io/amo/v/mangashelf?color=d6336c&label=firefox%20add-ons&logo=firefoxbrowser&logoColor=white)](https://addons.mozilla.org/firefox/addon/mangashelf/)
[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/clbmdmdncefpfcailjnilghkldlkifif?color=d6336c&label=chrome%20web%20store&logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/mangashelf-manga-cbz-down/clbmdmdncefpfcailjnilghkldlkifif)

Browser extension that downloads manga chapters and image galleries as a folder of
numbered images, a ZIP, or a CBZ. Best used together with
[YACReader](https://www.yacreader.com) (see [Reading your downloads](#reading-your-downloads)).

![The mangashelf popup on a Pepper&Carrot episode: ten pages selected, CBZ chosen](.github/screenshot-popup.png)

*Screenshot shows [Pepper&Carrot](https://www.peppercarrot.com) by David Revoy, CC BY 4.0.*

## Install

**Firefox / Floorp / LibreWolf**

Get it from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/mangashelf/), then pin it from the puzzle-piece menu
(gear next to mangashelf → **Pin to Toolbar**). Updates install automatically.

Floorp and LibreWolf can also install the file from GitHub, which gets new versions as soon
as they are released, before Mozilla's review:
1. Download `mangashelf-<version>-firefox.xpi` from the
   [Releases page](https://github.com/EldinBegano/mangashelf/releases/latest).
2. Open `about:addons` → gear icon → **Install Add-on From File…** → pick the file → **Add**.

That copy updates itself from GitHub. Regular Firefox only installs add-ons signed by
Mozilla, so use Firefox Add-ons there.

**Chrome / Chromium / Brave / Edge**

Get it from the [Chrome Web Store](https://chromewebstore.google.com/detail/mangashelf-manga-cbz-down/clbmdmdncefpfcailjnilghkldlkifif), then pin it from the puzzle-piece menu.
Updates install automatically. In Edge, allow extensions from other stores when it asks.

Without the store: download `mangashelf-<version>-chrome.zip` from the
[Releases page](https://github.com/EldinBegano/mangashelf/releases/latest), unzip it into a
folder you keep, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**
and pick that folder. The popup tells you when a new version is out.

## Use

1. Open a chapter or gallery and click the mangashelf icon.
2. Pick pages (Shift+click selects a range) and choose **Folder**, **ZIP** or **CBZ**.
3. Click **Download**. You can close the popup; the download keeps going, with its progress
   on the toolbar icon (a red **!** means a download had failures).
4. In the popup's download list: **Cancel** a running download, **Retry** one with failed
   pages (a folder gets just the missing pages; a ZIP/CBZ is rebuilt and replaces the partial
   one), or **Show** the file in its folder.

Files go to `Downloads/mangashelf/<site>/<series>/<chapter>/`.
Settings (⚙ in the popup): save location, default format, parallel downloads, MangaDex quality,
and an optional notification when a download finishes.

Right-click any image → **Download image with mangashelf**.

**Private windows:** downloads started in a private window show only in private windows,
aren't kept in the browser's download history, and are forgotten when the last private
window closes. The files still save to Downloads. In Firefox/Floorp, allow
**Run in Private Windows** for mangashelf in `about:addons` first.

## Reading your downloads

Save as **CBZ** (in the popup, or as the default in ⚙ settings) and open the files in a comic
reader. Every CBZ includes the series, chapter and right-to-left reading direction, and these
readers pick that up automatically.

| Reader | Runs on | Good for |
|---|---|---|
| [YACReader](https://www.yacreader.com) | Windows, macOS, Linux, iOS | Recommended. Desktop reader with a library and manga mode |
| [Kavita](https://www.kavitareader.com) / [Komga](https://komga.org) | Self-hosted, read in any browser | Phone and PC with synced reading progress |
| [Mihon](https://mihon.app) | Android | Reads CBZ files from your phone's storage ("Local source") |
| [MComix](https://sourceforge.net/projects/mcomix/) | Linux, Windows | Lightweight, right-to-left double pages |

YACReader only opens comic files (CBZ, CBR, PDF), not loose images, so pick **CBZ** rather
than **Folder**. For Kavita and Komga, set the folder template in ⚙ to `{series}/{chapter}`
so each series gets its own folder.

### Webtoons

Long strips (Asura etc.) need your reader's scroll mode: **Webtoon** in Kavita/Komga, **Long strip** in Mihon, continuous scroll in YACReader, fit width in image viewers.

## Supported sites

- **Full support:** MangaDex, the Manganato family (Saiyanmanga, Manganami, MangaKakalot, MangaNelo) and Asura Scans, including whole series
- **Tested with the image picker:** Webtoons, Weeb Central, MangaRead, Imgur
- **Other sites:** shows every image on the page to pick from. If images load as you
  scroll, click **Scroll & rescan**.

Full list and known problems: [SUPPORTED_SITES.md](SUPPORTED_SITES.md).

## License

MIT, see [LICENSE](LICENSE).
