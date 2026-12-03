# Catalog artwork

Only reviewed, licensed raster artwork belongs here. The initial inventory is intentionally empty. Each entry must reference an exact SHA-256 digest and a lowercase flat PNG, JPEG or WebP path. Bundled files are checked against the current catalog digest before use; otherwise the main process may retrieve the same fixed-repository path. No game-server image requests are made.

## Initial inventory covers

The four JPEGs for the initial inventory are original typographic and geometric title cards created for IdleProject (640x360), not screenshots, developer logos or official game art. Game names identify the catalog entries; no third-party artwork was incorporated. Source: IdleProject-created artwork, 2026-12-03. Actual hashes are in catalog/games.json. Official cover candidates must be licensed/authorized before replacing these cards.

## Revision 2 illustrated covers

The four previous JPEGs were replaced by original pixel-art WebP illustrations created with the deterministic maintainer tool `scripts/create-catalog-covers.py` (Python + Pillow, no runtime dependency). Generic fantasy landscape, explorer and companion designs; no official game art, game sprites, logos or screenshots. Original asset authorship is IdleProject, 2026-12-03. The four files total 47,670 bytes. Regeneration updates digests and increments the catalog revision only when metadata changes.
