# ATLAS Cargo Logistic — alpha foundation

Private development project for the Miami–San Andrés commerce and maritime cargo platform. Preserve the supplied logo and navy/gold/white palette. The current static prototype is the aesthetic reference, not a production storefront.

## Run locally

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory web
```
Open http://localhost:8080/. The manifest and service worker provide the initial PWA foundation. Installation and Android packaging still require platform testing. No live payments, account authentication, order submission or backend integration are present. Demo product names, categories, prices and tracking are placeholders; no official product lines or rates have been approved. Do not send payment or customer information to this prototype.

## GitHub

Create a new private repository named `atlas-cargo-app` in the intended Atlas account or organization at https://github.com/new (do not initialize it with a README). From this folder:

```sh
git init -b main
git add .
git commit -m "Initialize Atlas Cargo alpha foundation"
git remote add origin https://github.com/OWNER/atlas-cargo-app.git
git push -u origin main
```
Replace OWNER with the actual account/organization. Authenticate as the account authorized for that repository. Keep this project separate from all other apps. Do not commit credentials.

## Development roadmap

- Shared Android/PWA implementation and bilingual Spanish/English UI.
- Placeholder catalog, custom procurement, existing cargo shipments and consolidation calendar.
- Backend-backed customer accounts, quotes, verified Zelle receipts, procurement and staff permissions.
- Shipment tracking, FAQ, messaging and grounded smart assistant.
- Private alpha, controlled beta, then authorized public launch.

Marketplace: non-grocery merchandise under USD 200 before fees (working interpretation), minimum two-week lead time. Final product categories, prices, surcharges, payment recipient, delivery commitments and import policies require business confirmation. Existing official logo file: `web/assets/atlas-original.webp` (unaltered upload).

## Layout

- `web/index.html` — interactive bilingual design prototype
- `web/manifest.webmanifest` — initial PWA manifest
- `web/sw.js` — static offline shell service worker
- `web/assets/` — supplied logo and resized/padded app icons

The Android project and production backend are not yet initialized.
