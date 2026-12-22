# FindDoctors City Sweep Extension

This Chrome extension runs the availability scan from your live `finddoctors.gov.gr` browser session, so you do not need to paste code into DevTools.

## What it does

- Choose a `Ειδικότητα`, a `Νομός`, the `Φορείς ραντεβού` to include and a date range
- Scans the whole prefecture from the live page session, with one search per provider type
- Lists the cities that have free appointments, with the first available date, as soon as each one is found
- Filters the cities by `groupName` and sorts them by name, first available date or distance from you
- Exports the list to CSV

The full specification is in [docs/SPECIFICATIONS.md](docs/SPECIFICATIONS.md) (in Greek).

## Install

1. Open Chrome and go to `chrome://extensions`
2. Turn on **Developer mode**
3. Click **Load unpacked**
4. Select the folder of this repository

If the Chrome Web Store version is also installed, disable one of the two so that only one runs.

## Use

1. Open this page in Chrome and make sure you are signed in:

   `https://www.finddoctors.gov.gr/p-appointment/#/patients/search-appointment`

2. From the main menu, click **Σάρωση Πόλεων**, or click the extension icon from any appointment page.
3. Select the `Ειδικότητα` and the `Νομός`.
4. Check the date range. The default is the next 120 days.
5. Click **Έναρξη σάρωσης**. Cities appear in the table while the scan runs.
6. Filter by `groupName` or change the sorting if you want.
7. Click **Εξαγωγή CSV** if you want the current list as a file.

## Notes

- The scan runs from the page context inside your signed-in tab because direct external requests were returning `403`.
- The last settings, the lookup lists and the last results are kept in extension storage.
- `Παράλληλες κλήσεις` controls how many requests run at the same time (1 to 6, default 4). `Παύση μετά από κάθε κλήση` adds a delay after each request.
- If the site rejects requests, the scan continues and warns at the end that the results may be incomplete. Lower the parallel requests or add a pause and run it again.
- `groupName` is discovered from slot-calendar calls, so it is based on the first available week found for each provider.
