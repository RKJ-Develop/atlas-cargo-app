# Atlas Cargo Logistic — Alpha 0.33
Atlas 360: bilingual San Andrés customer PWA, Atlas Market (available by request), Atlas NOW (local stock), Atlas Freight (shipping and special cargo), Operations Center, warehouse and courier workspaces.

## Private alpha, not a live payment release
The Cloudflare Worker and D1 database support authenticated private-alpha accounts, real stored test requests, freight and NOW holds, quotes, simulated payment records, assisted purchasing, warehouse/courier custody records, communication and financial operations. **Do not send real payments or represent a test status as a real purchase/delivery.** Actual payment and production authorization remain launch gates.

The customer storefront contains no admin UI scripts. Procurement workflows and seed dataset are internal authenticated APIs; public GitHub source/history is a separate access boundary and must be made private by the repository owner before public launch. Preserve actual brand/specification and required disclosures/attribution.

## Deployment
Use the incremental versioned release ZIP and its `deploy-atlas.sh` from a clean local checkout. The script checks baseline file hashes, runs local simulated tests, installs the changed files, retires obsolete static assets, deploys the existing Worker and pushes the commit. Do not deploy from an arbitrary earlier version or send credentials to the app source. See the release notes bundled with each update. No new schema migration for 0.33.

Use the customer app at https://app.atlascargo.vip/ and the Operations Center at https://app.atlascargo.vip/market-admin.html. The management and customer origins have not yet been separated; actual administrator and staff authorization remains on the server. Native release, account recovery, role-hardening, real payments and fulfillment reconciliation are planned stages after Alpha 0.33.
