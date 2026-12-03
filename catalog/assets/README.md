# Catalog artwork

Each game can have an independently configured cover source in `catalog/cover-sources.json`. The current four cover files are optimized copies of owner-supplied third-party images, not original IdleProject artwork. Their source provenance is recorded in that manifest. The owner confirmed authorization for these specific supplied assets; see maintainer approval below. Confirm rights for future replacements. A working public image URL is not proof of a license.

## Updating a cover

1. Set or update the game's source URL in the manifest. Download and review the actual source image using the maintainer's browser; save it as `<game-id>.source` in a local staging directory. Do not commit the originals or temporary signed URLs.
2. Run `python scripts/import-catalog-covers.py <source-directory>` (Python and Pillow, maintainer only). It imports matching configured files, preserves the full artwork with a dark blurred backdrop when aspect ratios differ, writes bounded 640x360 WebP files, updates SHA-256 and bumps the catalog revision if content changes. It does not contact any URL.
3. Review the output, confirm rights and run catalog and application tests before publishing. For a game without a cover, omit its image field or set the supported local placeholder; remove its unused source and asset as appropriate and increment the revision.

Bundled or fixed-repository cached bytes are validated against each entry's digest. No direct third-party image requests occur in the running desktop app. Unconfigured, unavailable or rejected artwork has a local CSS/icon fallback based on category and tags, with a generic default. No new runtime dependency.

Maintainer approval (2026-12-03): the project owner confirmed authorization to publish these four supplied promotional images, citing the games' promotion/referral programs. The images remain third-party artwork; the approval is recorded as an owner representation, not an independently verified license or a grant of ownership. Source provenance is retained; remove or replace any asset if its rights holder requests it.
