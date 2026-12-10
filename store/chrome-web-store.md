# Chrome Web Store listing

Everything needed to submit mangashelf to the Chrome Web Store. Copy each field into the
Developer Dashboard (https://chrome.google.com/webstore/devconsole).

## Files to upload

```sh
npm ci
npm run zip:cws
```

- **Package:** `.output/mangashelf-<version>-cws.zip` (store name in the manifest; the store
  adds its own `update_url`, so the popup's GitHub update notice stays off)
- **Store icon:** `public/icon/128.png`
- **Screenshot:** `store/screenshot-1.png` (1280×800)
- **Small promo tile:** `store/promo-small.png` (440×280, from `store/promo-small.svg`)

## Store listing tab

**Description:** same as the Firefox Add-ons description in `store/firefox-add-ons.md`.

**Category:** Tools

**Language:** English

**Homepage:** https://eldinbegano.github.io/mangashelf/

**Support:** https://github.com/EldinBegano/mangashelf/issues

## Privacy practices tab

**Single purpose:**

> Download the images of the manga chapter or gallery the user is viewing, as a folder of
> numbered images, a ZIP or a CBZ archive.

**Permission justifications:**

- **activeTab:** reads the current page when the user clicks the toolbar button, to find
  the chapter's images.
- **scripting:** injects the script that lists the page's images, only on click.
- **downloads:** saves the images or the ZIP/CBZ archive.
- **storage:** settings, the download list, and each tab's last scan so the popup opens
  instantly.
- **contextMenus:** "Download image with mangashelf" and "Download all pages with mangashelf".
- **declarativeNetRequest:** sets the page's Referer on mangashelf's own image requests
  (session rules, not tied to any tab), because many image hosts reject requests without
  it. Never touches normal browsing.
- **offscreen:** builds ZIP/CBZ archives and runs long downloads outside the service worker,
  which Chrome would otherwise stop mid-download.
- **notifications** (optional): tells the user a download finished, only if they turn it on.
- **Host permission `<all_urls>`:** chapters can be on any site, and their images come from
  whatever host serves them, so mangashelf must be able to fetch from any site.

**Remote code:** No, I am not using remote code.

Certify all three data statements (no selling, no unrelated use, no creditworthiness use).

**Data usage:** tick "Website content" only (it reads the page to find the images).

**Privacy policy URL:** https://eldinbegano.github.io/mangashelf/privacy.html

## Submission checklist

1. Dashboard → **New item** → upload the `-cws.zip`.
2. Fill in **Store listing**, **Privacy practices** and **Distribution** (Public, all regions).
3. Submit. `<all_urls>` means an in-depth review: expect days to a few weeks.
4. Once it's approved, add the Chrome Web Store link to the README and the landing page,
   and drop the "Load unpacked" steps to a fallback. *Done: listed at
   https://chromewebstore.google.com/detail/mangashelf-manga-cbz-down/clbmdmdncefpfcailjnilghkldlkifif.*

## Later releases

Run `npm run zip:cws` and upload it under **Package** → **Upload new package**, then submit.

**If the review objects to site support:** same fallback as for Firefox Add-ons: ship the
store build without adapters for unlicensed sites.
