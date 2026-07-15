# FindDoctors City Sweep Extension

This Chrome extension runs the availability scan from your live `finddoctors.gov.gr` browser session, so you do not need to paste code into DevTools.

## What it does

- Step 1: choose `Ειδικότητα`
- Includes all `Φορείς Ραντεβού`
- Step 2: choose `Νομός`
- Scans availability from the live page session
- Step 3: filters the available `Πόλη` list by discovered `groupName`
- Exports the filtered city list to CSV

## Install

1. Open Chrome and go to `chrome://extensions`
2. Turn on **Developer mode**
3. Click **Load unpacked**
4. Select this folder:

   `D:\Projects\insurance-company-policies\tooling\finddoctors-city-scan-extension`

## Use

1. Open this page in Chrome and make sure you are signed in:

   `https://www.finddoctors.gov.gr/p-appointment/#/patients/search-appointment`

2. From the main menu, click **Σάρωση Πόλεων**, or click the extension icon from any appointment page.
3. Select the `Ειδικότητα`.
4. Select the `Νομός`.
5. Click **Φόρτωση GroupName και Πόλεων**.
6. Wait for the scan to finish.
7. Choose a `groupName` if you want to filter the city list.
8. Click **Export CSV** if you want the current city list as a file.

## Notes

- The scan runs from the page context inside your signed-in tab because direct external requests were returning `403`.
- The popup stores the last config and last run state in extension storage.
- `Pause ms` adds a delay between provider checks. Set it to `0` for faster scans.
- `Παράλληλοι έλεγχοι` controls scan concurrency. The default `4` is faster while keeping request load bounded; use `1` for fully sequential scanning.
- `groupName` is discovered from slot-calendar calls, so step 3 is based on the first available week found for each provider.
