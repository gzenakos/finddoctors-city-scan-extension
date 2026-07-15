# Chrome Web Store Listing

Use this file as the source text for the Chrome Web Store dashboard.

## Suggested name

`FindDoctors Σάρωση Πόλεων`

## Short description

`Βρίσκει διαθέσιμες πόλεις στο finddoctors.gov.gr με φίλτρα ειδικότητας, νομού, φορέων και groupName.`

## Detailed description

Το FindDoctors Σάρωση Πόλεων βοηθά τον χρήστη να εντοπίσει πιο γρήγορα διαθέσιμες πόλεις για ραντεβού μέσα από το finddoctors.gov.gr.

Η επέκταση λειτουργεί πάνω στην ήδη ανοιχτή και συνδεδεμένη συνεδρία του χρήστη και προσφέρει:

- επιλογή Ειδικότητας
- επιλογή Νομού
- ενεργοποίηση ή απενεργοποίηση Φορέων Ραντεβού
- εύρεση διαθέσιμων πόλεων και `groupName`
- ταξινόμηση πόλεων με βάση την απόσταση από την τρέχουσα τοποθεσία του χρήστη, μόνο αν το ζητήσει ο ίδιος
- εξαγωγή των αποτελεσμάτων σε CSV

Η επέκταση δεν ζητά λογαριασμό, δεν στέλνει δεδομένα σε δικό της backend και χρησιμοποιεί μόνο τη live συνεδρία του χρήστη στο finddoctors.gov.gr για να εκτελέσει την αναζήτηση που ο ίδιος ξεκινά.

## Single purpose

`Βοηθά τον χρήστη να βρει διαθέσιμες πόλεις και groupName για ραντεβού στο finddoctors.gov.gr από την ενεργή συνδεδεμένη συνεδρία του.`

## Permissions justification

- `storage`: αποθήκευση τελευταίων επιλογών και τελευταίων αποτελεσμάτων τοπικά στον browser
- `tabs`: εντοπισμός της ενεργής καρτέλας του finddoctors.gov.gr και αποστολή μηνυμάτων μόνο σε αυτή
- `https://www.finddoctors.gov.gr/*`: εκτέλεση της επέκτασης μόνο πάνω στο συγκεκριμένο site
- `geolocation` in practice: δεν υπάρχει manifest permission, αλλά ο browser μπορεί να ζητήσει τοποθεσία μόνο όταν ο χρήστης πατήσει `Ταξινόμηση κοντά μου`

## Privacy tab notes

Declare these accurately in the dashboard:

- User data handled: optional precise or approximate location, website content limited to the active FindDoctors page session, user-selected filters, locally stored results
- Data purpose: core functionality only
- Data sale: no
- Data transfer to unrelated third parties: no
- Creditworthiness or lending decisions: no

## Test instructions

1. Ανοίξτε τη σελίδα:

   `https://www.finddoctors.gov.gr/p-appointment/#/patients/search-appointment`

2. Συνδεθείτε κανονικά στο site.
3. Πατήστε το εικονίδιο της επέκτασης.
4. Επιλέξτε `Ειδικότητα`.
5. Επιλέξτε `Νομός`.
6. Προαιρετικά ανοίξτε `Προχωρημένες ρυθμίσεις` και δοκιμάστε ένα από τα presets ημερομηνιών.
7. Πατήστε `Φόρτωση GroupName και Πόλεων`.
8. Περιμένετε να ολοκληρωθεί η αναζήτηση.
9. Ελέγξτε ότι εμφανίζονται `Πόλεις`, `groupName`, `Φορείς`, `Απόσταση`.
10. Πατήστε `Ταξινόμηση κοντά μου` και εγκρίνετε την πρόσβαση τοποθεσίας.
11. Προαιρετικά πατήστε `Εξαγωγή CSV`.

## Assets prepared locally

- Extension ZIP: `dist/finddoctors-city-scan-extension-<version>.zip`
- Extension icons: `icons/`
- Small promo image: `webstore-assets/small-promo-440x280.png`
- Screenshot: `webstore-assets/screenshot-1280x800.png`

## Before submitting

- Review the Greek text in the listing and adjust phrasing if needed.
- Replace the contact placeholder in `webstore/privacy-policy-template.html`.
- Host the privacy policy at a public URL.
