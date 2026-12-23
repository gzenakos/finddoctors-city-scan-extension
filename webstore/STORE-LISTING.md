# Chrome Web Store Listing

Use this file as the source text for the Chrome Web Store dashboard.

## Suggested name

`Rantevou Radar – Ραντεβού ΕΟΠΥΥ (finddoctors)`

## Short description

`Βρίσκει διαθέσιμες πόλεις στο finddoctors.gov.gr με φίλτρα ειδικότητας, νομού, φορέων και ζώνης ωρών.`

## Detailed description

Το «Rantevou Radar» βοηθά τον χρήστη να εντοπίσει πιο γρήγορα διαθέσιμες πόλεις για ραντεβού μέσα από το finddoctors.gov.gr.

Η επέκταση λειτουργεί πάνω στην ήδη ανοιχτή και συνδεδεμένη συνεδρία του χρήστη και προσφέρει:

- επιλογή Ειδικότητας και Νομού, με αναζήτηση μέσα στη λίστα
- ενεργοποίηση ή απενεργοποίηση Φορέων Ραντεβού
- εύρεση διαθέσιμων πόλεων, με την πρώτη διαθέσιμη ημερομηνία και τις ζώνες ωρών καθεμιάς
- λίστα των παρόχων κάθε πόλης, και προβολή τους σε χάρτη
- άνοιγμα ενός αποτελέσματος στο «Νέο Ραντεβού» του site, ως το βήμα όπου φαίνονται οι ώρες· το ραντεβού το κλείνει πάντα ο χρήστης
- ταξινόμηση κατά ημερομηνία, κατά απόσταση από την τοποθεσία του χρήστη (μόνο αν το ζητήσει) ή κατά απόσταση από ταχυδρομικό κώδικα
- ρολόι που δείχνει πόσος χρόνος απομένει στη συνεδρία, με κουμπί ανανέωσης
- εξαγωγή των αποτελεσμάτων σε CSV

Η επέκταση δεν ζητά λογαριασμό, δεν στέλνει δεδομένα σε δικό της backend και χρησιμοποιεί μόνο τη live συνεδρία του χρήστη στο finddoctors.gov.gr για να εκτελέσει την αναζήτηση που ο ίδιος ξεκινά. Οι εικόνες του χάρτη έρχονται από το Geoapify, και μόνο όταν ο χρήστης ανοίξει τον χάρτη.

Το «Rantevou Radar» είναι ανεξάρτητο εργαλείο. Δεν είναι επίσημη εφαρμογή του ΕΟΠΥΥ, της ΗΔΙΚΑ ή του Υπουργείου Υγείας και δεν συνδέεται με αυτούς.

## Single purpose

`Βοηθά τον χρήστη να βρει διαθέσιμες πόλεις και ζώνες ωρών για ραντεβού στο finddoctors.gov.gr από την ενεργή συνδεδεμένη συνεδρία του.`

## Permissions justification

- `storage`: αποθήκευση τελευταίων επιλογών και τελευταίων αποτελεσμάτων τοπικά στον browser
- `tabs`: εντοπισμός της ενεργής καρτέλας του finddoctors.gov.gr και αποστολή μηνυμάτων μόνο σε αυτή
- `https://www.finddoctors.gov.gr/*`: εκτέλεση της επέκτασης μόνο πάνω στο συγκεκριμένο site
- `geolocation` in practice: δεν υπάρχει manifest permission, αλλά ο browser μπορεί να ζητήσει τοποθεσία μόνο όταν ο χρήστης διαλέξει ταξινόμηση `Απόσταση από εμένα`

## Privacy tab notes

Declare these accurately in the dashboard:

- User data handled: optional precise or approximate location, an optional postal code typed by the user, website content limited to the active FindDoctors page session, user-selected filters, locally stored results
- Data purpose: core functionality only
- Data sale: no
- Data transfer to unrelated third parties: no
- Creditworthiness or lending decisions: no

## Test instructions

1. Ανοίξτε τη σελίδα:

   `https://www.finddoctors.gov.gr/p-appointment/#/patients/search-appointment`

2. Συνδεθείτε κανονικά στο site.
3. Πατήστε το στρογγυλό κουμπί με το logo του ραντάρ κάτω από το κουμπί αρχικής σελίδας του site, ή το εικονίδιο της επέκτασης.
4. Στην καρτέλα `Αναζήτηση` γράψτε ή διαλέξτε `Ειδικότητα` και `Νομός`.
5. Προαιρετικά αλλάξτε το `Διάστημα`.
6. Πατήστε `Έναρξη σάρωσης` και περιμένετε να ολοκληρωθεί.
7. Στην καρτέλα `Αποτελέσματα` ελέγξτε ότι εμφανίζονται `Πόλη`, `Πρώτη διαθέσιμη`, `Ζώνη ωρών`, `Φορείς`, `Πάροχοι`.
8. Πατήστε `+Ν ακόμη πάροχοι` σε μια πόλη για να δείτε όλους τους παρόχους της, και το `Χάρτης` για να τους δείτε σε χάρτη. Με κλικ σε μια πινέζα ανοίγει πάνω της ο πάροχος με το κουμπί `Κλείσε ραντεβού`.
9. Πατήστε `Κλείσε ραντεβού` σε έναν πάροχο. Το site πρέπει να ανοίξει στο βήμα `Επιλογή` για εκείνον τον πάροχο, χωρίς να κλειστεί ραντεβού.
10. Στην `Ταξινόμηση` διαλέξτε `Απόσταση από εμένα` και εγκρίνετε την πρόσβαση τοποθεσίας, ή `Απόσταση από ΤΚ` και γράψτε έναν ταχυδρομικό κώδικα.
11. Προαιρετικά πατήστε `Εξαγωγή CSV`.

## Assets prepared locally

- Extension ZIP: `dist/finddoctors-city-scan-extension-<version>.zip`
- Extension icons: `icons/`
- Small promo image: `webstore-assets/small-promo-440x280.png`
- Screenshots, taken from the real window with sample data by `scripts/capture-screenshots.ps1`: `webstore-assets/screenshot-1280x800.png` (results), `webstore-assets/screenshot-search-1280x800.png` (search form) and `webstore-assets/screenshot-map-1280x800.png` (map)

## Before submitting

- Review the Greek text in the listing and adjust phrasing if needed.
- The privacy policy is public at `https://gzenakos.github.io/finddoctors-city-scan-extension/webstore/`. GitHub Pages serves `webstore/index.html` from the `main` branch, so a change to that file goes live with the next push. Keep `webstore/privacy-policy-template.html` the same as it.
- Paste that address in the `Privacy policy URL` field.
