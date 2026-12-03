# Games Hub curator workflow

This is the current operational source of truth. Older milestones in catalog/README.md describe historical states.

## Community submissions

The Hub opens fixed public GitHub Issue Forms for game suggestions and developer partnership requests only after an explicit click. GitHub requires an account. No issue is created automatically; no workspace metadata, credentials, telemetry or referral codes are sent. Users can copy the fixed form links instead. Games themselves always open inside the app; GitHub community requests are an explicitly disclosed exception.

Review each request manually. Confirm the official HTTPS destination, actual gameplay, relevant game terms and multiple-account policy, source evidence, artwork redistribution permission, and any commercial relationship. Reject unsafe destinations, false claims, undisclosed paid placement and private data. A request is not approval. Keep private commercial discussions out of public issues; do not invent a contact channel.

## Publish a compatible inventory update

1. Start a dedicated branch from main. Edit catalog/games.json. Use a unique stable lowercase slug, official HTTPS URL, English description, optional pt/es/zh-Hans, categories/tags, enabled, reviewedAt and evidence sources. Reserve fixture-* IDs for tests. A canonical URL change can affect exact workspace matching; do not change IDs or existing URLs casually.
2. Optional cover: obtain authorized artwork, configure catalog/cover-sources.json, download to a temporary staging directory as <id>.source and run the offline importer documented in catalog/assets/README.md. The target is WebP 640x360 below 100 KiB. Missing image uses a themed placeholder. Never commit expiring signed URLs, raw source images or secrets.
3. Optional referral: exact same-origin HTTPS link, distinct from canonical, English disclosure required. No referral is also valid. Optional editorial featuredOrder sets order (lower first). Partner placement requires schemaVersion 2, verified relationship and explicit partner.order, partner.paid and localized disclosure. Paid is labeled sponsored; partners are separate from editorial features. Do not label a referral-only game a partner. Keep schema 1 unless a reviewed schema change is intentional; old incompatible clients keep their last valid inventory.
4. Increment revision once or more when changing normalized inventory, including image hashes; never reuse or decrease revision. For rollback, publish the desired older inventory at a higher revision. Disable via enabled:false if necessary; existing workspace sessions are not deleted or rewritten.
5. Validate every catalog entry and asset: `pnpm test src/shared/catalog`. For comparison against main, set CATALOG_BASE_SHA to the exact base commit SHA before running the tests (CI sets it automatically). A changed inventory at the same revision, downgrade, missing asset, bad hash or invalid raster fails. Review source rights and descriptions separately; syntactic validation does not verify claims. Use a PR and await checks before merge.
6. Merge only approved changes to main. Compatible catalog-only edits do not require a new app version: the desktop fetches the fixed raw GitHub main catalog and verified same-repository images. Current app refreshes on Hub entry if stale (24 h TTL), or manual refresh (shared 60 s attempt cooldown); remote propagation and network availability can delay discovery. Offline users retain the last usable inventory. No app reinstall is required. Do not manually tag/release for catalog-only changes.

## Review checklist

- Official site, no credentials or hidden redirectors; evidence and review date.
- New stable slug, nonduplicate canonical URL; category and accurate description.
- Cover source/rights, hash and actual raster; optional placeholder.
- Explicit referral disclosure or no referral; paid/partner label only if approved.
- Monotonic revision, passing CI, maintainer approval.
- Test update from the previous revision and offline fallback when changing schema/transport.

GH6 will consolidate a step-by-step owner guide with live update verification and full quality checklist. This document does not imply any game-specific permission, registration, reward or partnership guarantee.

Manual completo em portugues: [GUIA-PT-BR.md](GUIA-PT-BR.md).
