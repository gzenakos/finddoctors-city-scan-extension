# Web Store Prep

This folder contains the non-code materials for a Chrome Web Store submission.

## Files

- `STORE-LISTING.md`: draft listing text, permissions justification, and test instructions
- `index.html`: the privacy policy, public at `https://gzenakos.github.io/finddoctors-city-scan-extension/webstore/` through GitHub Pages
- `privacy-policy-template.html`: the same text, kept as a copy

## Generated assets

Run the asset generator to create:

- `../icons/icon16.png`
- `../icons/icon32.png`
- `../icons/icon48.png`
- `../icons/icon128.png`
- `../webstore-assets/small-promo-440x280.png`
- `../webstore-assets/screenshot-1280x800.png`

## Packaging

Run:

```powershell
powershell -ExecutionPolicy Bypass -File tooling/finddoctors-city-scan-extension/scripts/generate-assets.ps1
powershell -ExecutionPolicy Bypass -File tooling/finddoctors-city-scan-extension/scripts/package-webstore.ps1
```

The generated extension ZIP will be created in:

`../dist/`
