# Firefox Add-ons (addons.mozilla.org) listing

Everything needed to submit mangashelf to addons.mozilla.org (AMO). Copy each field into
the Developer Hub form.

## Files to upload

```sh
npm ci
npm run zip:amo
```

- **Add-on:** `.output/mangashelf-<version>-amo.zip` (no `update_url`; AMO delivers updates)
- **Source code:** `.output/mangashelf-<version>-amo-sources.zip` (the build is bundled, so
  AMO asks for the source; `BUILDING.md` inside explains how to rebuild it)
- **Screenshot:** `store/screenshot-1.png` (1280×800)

## Listing fields

**Name:** mangashelf: Manga & CBZ Downloader (set in the store build's manifest; the suffix
tells it apart from the unrelated "Manga Shelf" add-on already listed)

**URL slug:** mangashelf

**Summary** (250 characters max):

> Download manga, manhwa and webtoon chapters as CBZ, ZIP or image folders. Whole series at once on MangaDex, Madara and MangaReader (Themesia) sites; an image picker for any other site. CBZ files ready for Kavita, Komga and YACReader.

**Description:**

> mangashelf is a manga downloader for Firefox: it saves the chapter or gallery you're
> reading as a CBZ, a ZIP or a folder of numbered images, to keep and read offline.
>
> Works on:
> - MangaDex, read straight from its API, original or data-saver quality.
> - Sites built on the Madara and MangaReader (Themesia) WordPress themes, which run many
>   manga, manhwa and webtoon sites.
> - Any other site: the image picker lists every image on the page, pre-selects the
>   chapter's pages, and scrolls the page to load lazy images.
>
> Features:
> - Download one chapter, a range, or a whole series from its series page; chapters you
>   already have are marked.
> - CBZ files include ComicInfo.xml (series, chapter, volume, reading direction), so Kavita,
>   Komga, YACReader and Mihon sort and display them correctly.
> - Webtoon strips are tagged as long strips, and can be split into pages.
> - Downloads keep running after you close the popup, retry failed pages, and report any
>   page that couldn't be saved.
> - Private-window downloads stay out of history.
> - No accounts, no tracking, no ads.
>
> Please only download content you're allowed to keep, and respect each site's terms.
>
> Open source (MIT): https://github.com/EldinBegano/mangashelf

**Categories:** Download Management; Photos, Music & Videos

**Tags:** manga, manga downloader, manhwa, webtoon, comics, cbz, mangadex, kavita, komga, offline reading

**Homepage:** https://eldinbegano.github.io/mangashelf/

**Support site:** https://github.com/EldinBegano/mangashelf/issues

**License:** MIT License

**Privacy policy:** none needed. mangashelf collects no data; the manifest declares
`data_collection_permissions: none`.

**Compatibility:** Firefox for desktop only. Leave Android unticked; the download flow
hasn't been tested there.

## Notes to reviewer

> Build: Node.js 22+, then `npm ci && npm run zip:amo`. Output:
> `.output/mangashelf-<version>-amo.zip`. Full steps in BUILDING.md inside the source zip.
>
> Permissions:
> - `<all_urls>`: the user can open the popup on any site; mangashelf injects a content
>   script on click (via `scripting`) to list the page's images, and fetches those images
>   from whatever host serves them.
> - `declarativeNetRequest`: sets the page's Referer on mangashelf's own image requests
>   (requests not tied to a tab only), because many image hosts reject requests without it.
>   Rules are session rules and never touch normal browsing.
> - `downloads`: saves the images or the ZIP/CBZ archive.
> - `contextMenus`: "Download image with mangashelf" and "Download all pages with mangashelf".
> - `storage`: settings, the download list, and each tab's last scan so the popup opens
>   instantly (session storage, cleared when the browser closes; never for private windows).
> - `notifications` (optional, requested only when the user turns it on in the settings):
>   tells the user a download finished.
>
> No remote code, no analytics, no data sent anywhere except requests to the site the user
> is on, its image hosts, and the MangaDex API on MangaDex pages.
>
> Third-party code: Svelte runtime (UI) and fflate (ZIP). The `innerHTML` warning from the
> linter is Svelte's runtime cloning static templates, not dynamic content.

## Submission checklist

1. Sign in at https://addons.mozilla.org/developers/ with a Firefox account.
2. **Submit a New Add-on** → **On this site** (listed).
3. Upload the `-amo.zip`, tick Firefox only.
4. Answer **Yes** to "Do you need to submit source code?" and upload the `-amo-sources.zip`.
5. Fill in the listing fields above, add the screenshot, paste the reviewer notes.
6. Submit. Automatic checks run right away; a human review can take days to a few weeks.
7. Once it's approved, add an "Available on Firefox Add-ons" link to the README and the
   landing page. *Done: listed at https://addons.mozilla.org/firefox/addon/mangashelf/.*

## Later releases

Pushing a version tag runs `.github/workflows/amo.yml`, which builds `npm run zip:amo` and
uploads it with the sources zip as a new listed version (`web-ext sign --channel listed`).
The version's release notes come from its CHANGELOG section, and the notes to reviewer from
the quote above, so keep that quote current. The job doesn't wait for the review; the new
version reaches users once Mozilla approves it.

One-time setup:

1. Developer Hub → **Tools** → **Manage API Keys**
   (https://addons.mozilla.org/developers/addon/api/key/) → generate credentials.
2. GitHub repo → **Settings** → **Secrets and variables** → **Actions** → add
   `AMO_API_KEY` (the JWT issuer, `user:…`) and `AMO_API_SECRET` (the JWT secret).

Without the secrets the job only prints a warning. To submit the version on `main` again
(say, after a rejected review was fixed with a new version number), use **Actions** →
**Firefox Add-ons** → **Run workflow**.

By hand instead: run `npm run zip:amo` and upload the new version in the Developer Hub
(**Manage Status & Versions** → **Upload a New Version**), again with the sources zip.

**If the review objects to site support:** reviewers may object to adapters for sites that
host unlicensed manga. Then the listed build can ship without the Manganato adapter
(MangaDex and the generic picker only) while GitHub releases keep it.
