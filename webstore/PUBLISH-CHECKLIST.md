# Publish Checklist

## Files to use

- Extension ZIP:
  `../dist/finddoctors-city-scan-extension-0.2.0.zip`
- Promo image:
  `../webstore-assets/small-promo-440x280.png`
- Screenshot:
  `../webstore-assets/screenshot-1280x800.png`
- Store listing text:
  `./STORE-LISTING.md`
- Privacy policy HTML:
  `./privacy-policy-template.html`

## Before opening the Chrome Developer Dashboard

1. Replace the contact placeholder in `privacy-policy-template.html`.
2. Publish that HTML file at a public HTTPS URL.
3. Keep the final public URL ready for the `Privacy policy URL` field.

## Privacy form values

### Single purpose description

This extension helps users find available appointment cities and groupName values on finddoctors.gov.gr from their own signed-in session, using filters for speciality, prefecture, provider types, date range, and optional distance-based sorting.

### storage justification

The extension uses chrome.storage only to save the user's last selected filters and the latest local search state/results inside the browser, so the popup can restore the previous configuration and export results without requiring the user to re-enter settings each time.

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
7. Paste the public privacy-policy URL.
8. Set visibility:
   - `Unlisted` for direct-link sharing without a public listing
   - `Public` for a normal public listing
9. Submit for review.

## Notes

- If you only want direct install by link, choose `Unlisted`.
- If Google rejects the first submission, the most likely review topics are host permission scope and privacy disclosures, not the packaging itself.
