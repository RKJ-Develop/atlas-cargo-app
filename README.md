# Atlas Cargo Logistic — Alpha 0.34
Atlas 360: bilingual San Andrés customer PWA, Atlas Market (available by request), Atlas NOW (local stock), Atlas Freight (shipping and special cargo), Operations Center, warehouse and courier workspaces.

## Private alpha
Existing authenticated private-alpha accounts, stored test requests, freight and NOW holds, quotes, simulated payment records, assisted purchasing, warehouse/courier custody, communications and financial operations remain available. **Do not send real payment or represent simulated status as actual procurement.**

## Market variety
Build toward 2,000 diverse featured products, with 213 curated product families, recent reported purchase signals, category interleaving, type caps and approximate title deduplication. Each operator-started job explores up to ten families, up to twelve raw results per family. Only screened, ranked country candidates with approved image handling are auto-published, request-only. Exact San Andrés delivery, variants, inventory and final landed price must be confirmed before quoting. Browsing is not stock verification. Search includes up to 5,000 visible listings; excess repeated items stay searchable rather than being deleted.

Atlas reserves up to $4 per UTC month for sourcing and up to $4.50 combined with AutoVerify. This is an internal reservation cap, not a provider balance or guarantee of free billing. No scraper runs start on deployment. External usage, paid plan and provider charges must be checked on Apify.

## Security
Browser owner login exchanges existing admin secret for a two-hour HttpOnly session. Managers and other staff continue using individual credentials. Customers may generate one-use recovery keys, rotate credentials and revoke other sessions. No email-based recovery. If both keys are lost recovery remains manual/unavailable until identity verification is designed. Owner security activity contains actor identifiers and event types, not secrets or request bodies. CLI bearer compatibility remains until explicitly disabled. Repository owner must make public GitHub history private; prior public copies cannot be recalled.

## Deployment
Use the incremental ZIP and deploy-atlas.sh from a clean Alpha 0.33 checkout. An additive, idempotent D1 schema creates only new security and popularity tables. Existing rows are not migrated or deleted. Separate admin origin enforcement is available but intentionally not enabled until DNS/domain attachment is confirmed. See RELEASE-034.md for activation and rollback steps. No real payments enabled.
