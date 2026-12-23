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
