# Publish Checklist

## Files to use

- Extension ZIP:
  `../dist/finddoctors-city-scan-extension-<version>.zip`, made by `scripts/package-webstore.ps1` for the
  version in `manifest.json`
- Promo image:
  `../webstore-assets/small-promo-440x280.png`
- Screenshots:
  `../webstore-assets/screenshot-1280x800.png`, `../webstore-assets/screenshot-search-1280x800.png` and `../webstore-assets/screenshot-map-1280x800.png`
- Store listing text:
  `./STORE-LISTING.md`
- Privacy policy HTML:
  `./privacy-policy-template.html`

## Before opening the Chrome Developer Dashboard

1. Check that `index.html` in this folder says what the extension does now. GitHub Pages serves it from the `main` branch, so a push publishes it.
2. Open `https://gzenakos.github.io/finddoctors-city-scan-extension/webstore/` and confirm that it shows the current text.
3. Use that address for the `Privacy policy URL` field.

## Privacy form values

### Single purpose description

This extension helps users find available appointment cities and time ranges on finddoctors.gov.gr from their own signed-in session, using filters for speciality, prefecture, provider types, date range, and optional distance-based sorting.

### storage justification

The extension uses chrome.storage only to save, inside the browser, the user's last selected filters, the latest search state and results, a postal code the user typed for distance sorting, the postal codes and coordinates of providers returned by the site, the position of its on-page button and the time of the last request to the site. This lets the window restore the previous configuration, export results and show the session clock without asking the user to re-enter anything.

### tabs justification

The extension uses the tabs permission only to identify the currently active FindDoctors tab and send messages to that tab so the search runs in the user's own signed-in browser session. It does not read browsing history, monitor navigation, or collect data from unrelated tabs.

### Host permission justification

The extension is limited to https://www.finddoctors.gov.gr/* because it injects its content script only on the FindDoctors appointment pages and uses the site's own authenticated page context to request availability data and display results to the user. The host permission is required for the extension's single purpose and is not used on any other website.

### Remote code

Select:

`No, I am not using Remote code`

If justification is requested, use:

All executable JavaScript used by the extension is packaged inside the extension bundle. The extension fetches appointment data from finddoctors.gov.gr but does not download or execute remote JavaScript, WebAssembly, or code strings via eval or similar mechanisms.

### Data usage checkboxes

Check:

- Health information
- Location
- Website content

Also certify all three limited-use statements.

## Suggested submission flow

1. Open the Chrome Developer Dashboard.
2. Click `Add new item`.
3. Upload the ZIP file.
4. Fill Store Listing using `STORE-LISTING.md`.
5. Fill Privacy using the text above.
6. Upload the promo image and screenshot.
7. Paste the privacy policy URL: `https://gzenakos.github.io/finddoctors-city-scan-extension/webstore/`
8. Set visibility:
   - `Unlisted` for direct-link sharing without a public listing
   - `Public` for a normal public listing
9. Submit for review.

## Notes

- If you only want direct install by link, choose `Unlisted`.
- The map loads its pictures from `maps.geoapify.com` (Geoapify) when the user opens it. Check that `TILE_KEY` in `map-view.js` holds the project's key before packaging. Say so if the review asks about network requests. No user data goes with them.
- If Google rejects the first submission, the most likely review topics are host permission scope and privacy disclosures, not the packaging itself.

## Firefox, for desktop and Android (addons.mozilla.org)

Chrome on a phone runs no extensions. Firefox for Android does, and it installs them from Mozilla's store.

1. Build the package with `scripts/package-firefox.ps1`. Upload `../dist/finddoctors-city-scan-extension-firefox-<version>.zip`, not the Chrome ZIP.
2. Open `https://addons.mozilla.org/developers/addon/submit/distribution` and sign in with a Mozilla account.
3. Choose `On this site`, upload the ZIP and tick both `Firefox` and `Firefox for Android` as compatible.
4. Source code: answer `No`. The files are plain, hand-written JavaScript with no build step.
5. Name, summary and description: take them from `./STORE-LISTING.md`.
6. Privacy policy: `https://gzenakos.github.io/finddoctors-city-scan-extension/webstore/`
7. Notes for reviewers, in English: the extension works only on `www.finddoctors.gov.gr`, in the user's own signed-in session, and sends that site the same requests its own pages send. Nothing goes to the author. The map loads tile images from `maps.geoapify.com` when the user opens it. A reviewer cannot sign in without Greek Taxisnet credentials, so `tests/harness/` in the public repository is a stand-in site that runs the real files.

The manifest of this package says the extension collects no data (`data_collection_permissions: none`). Mozilla defines data transmission widely, so check that statement against its list of data types before the first submission. The two things that leave the browser are named in step 7.

The extension id in `scripts/package-firefox.ps1` must stay the same in every version.
