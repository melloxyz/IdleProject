# IdleProject

Independent, local-first desktop workspace for browser-based idle games.

IdleProject is a provisional development name. The current baseline provides a browser-like experience with isolated accounts across multiple games. A community extension engine, SDK and registry are planned, not implemented.

## Current features

- Game tabs for arbitrary web game URLs.
- Persistent Chromium session per account, including cookies and local storage.
- Grid, single, columns, rows and free layouts.
- Per-account mute, zoom, reload, pop-out and close.
- CPU and memory monitoring, configurable shortcuts, tray behavior and sleep prevention.
- Light/dark themes and Portuguese, English, Spanish and Simplified Chinese.
- Local workspace and game-list import/export.

## Development

Requirements: Node.js 24, pnpm 10.34.0.

    corepack pnpm@10.34.0 install --frozen-lockfile
    corepack pnpm@10.34.0 test
    corepack pnpm@10.34.0 run typecheck:node
    corepack pnpm@10.34.0 run typecheck:web
    corepack pnpm@10.34.0 build
    corepack pnpm@10.34.0 dev

Electron provides native WebContentsView instances and persistent partitions per account. React, HeroUI, Tailwind CSS and Zustand form the shell. Shared TypeScript reducers contain workspace rules. The isolation verification command tests distinct cookies and localStorage.

## Distribution and privacy

The project is independent and local-first; game websites communicate with their own services. Packaged applications check the official GitHub releases for updates. Native automatic installation remains disabled. Official distributions are published from validated versioned main commits.

## Credits and license

The initial codebase is derived from [Idle Manager by MatheusBBarni](https://github.com/MatheusBBarni/idle-manager), upstream commit c5e09fba22c64f79b5672d22dbb617cb4ea03e04 (v0.5.2), used under the MIT License. Thanks to the original author and contributors for the session-isolation foundation and browser-like UI.

IdleProject is independently maintained by melloxyz and is not affiliated with the original project. The original copyright and permission notice are preserved in [LICENSE](LICENSE).


## Windows distribution

Use Node.js 24 and pnpm 10.34.0 (declared in package.json). Run the checks before packaging:

    pnpm lint
    pnpm test
    pnpm typecheck
    pnpm build
    pnpm verify:isolation
    pnpm dist:win

The Windows build produces separate x64 Setup and Portable executables under dist/. Portable creates IdleProject-data/ next to the original executable, not the temporary extraction. Keep this directory with the executable and use a writable location. The installed app continues to use the OS application profile. Launch-at-startup is disabled for Portable. Workspace encryption and Chromium credentials may be bound to the Windows user/device; use workspace export/import for metadata and expect to sign in again when moving machines. If an encrypted portable workspace cannot be decrypted, startup stops rather than overwriting it.

## CI and releases

CI runs lint, unit tests, typecheck, build and real Electron UI integration, isolation, persistence and recovery on Windows and Linux. Manual Build distribution creates artifacts on Windows, Linux and macOS Intel/ARM without publication. Release runs only for an exact version tag on main history, blocks high/critical dependency audit findings, builds all platforms, validates the expected assets, generates SHA256SUMS.txt and publishes a draft only after assets are uploaded. SBOMs describe npm source/build dependencies including Electron and bundled renderer dependencies, not a full binary inventory. Native automatic installation remains disabled. Artifacts are unsigned until signing is configured; hosted workflow execution requires an independent GitHub repository. Do not publish vulnerable builds.

## Versioning

The app follows semantic versioning (MAJOR.MINOR.PATCH). The canonical version is the version field in package.json; Electron reports that same version to the interface and the distribution filenames derive from it. The first internal baseline is 0.1.0. During initial development, 0.x versions are public development releases, not a promise of API stability. Increment PATCH for fixes and MINOR for feature milestones. The first production-maturity milestone will be 1.0.0 only after explicit approval. Optional alpha, beta or rc suffixes identify test candidates. Git tags use v followed by the exact package version. Unsuffixed versions, including 0.x, are normal GitHub releases; only explicit prerelease suffixes are marked as prereleases. The historical v0.1.1 remains unchanged. See CHANGELOG.md for recorded milestones.

### Preparing an approved version

A normal feature or CI fix does not increment the application version and never triggers publication. Add user-facing changes under `## [Unreleased]` in CHANGELOG.md. For an explicitly approved version, create a dedicated version branch from main and run:

    corepack pnpm@10.34.0 release:prepare <approved-version>
    corepack pnpm@10.34.0 release:check

The command requires a strictly higher SemVer version and pending notes, updates only package.json and CHANGELOG.md, and does not commit, push, tag or publish. Review the diff, open a version PR, merge only with owner approval, and confirm CI, CodeQL and dependency security on the exact main commit. CI rejects downgrades and mismatched changelog entries.

Approval of a distributable version PR authorizes automatic publication after the exact main checks pass. The activation workflow creates an exact matching version tag on the reviewed main commit and dispatches Release. The Release workflow checks tag/version consistency, main ancestry, the latest successful main-push checks for that SHA, and a fresh dependency audit. It builds all four platform packages using the existing distribution workflow, checks the complete file inventory and local SHA-256 manifest, and uploads missing files into a draft. Each remote asset must have the expected name, size, uploaded state and SHA-256 digest before publication. Re-running with the identical assets is safe; a complete matching published release is never changed.

If publication fails, use the failed-job rerun with the original run's retained artifacts. Matching draft files are reused; conflicts, missing checks, unexpected files, moved tags and partial published releases fail closed. Never delete or overwrite published assets. A rebuilt binary can have a different hash even for the same commit: review conflicting drafts explicitly rather than clobbering them. Tags and releases require repository write access; owner approval is procedural, not a separate GitHub environment approval or protected-tag guarantee. Do not manually move tags. No new service or signing certificate is required by this workflow. Initial publication and real update discovery must be verified end to end.

### Integrated updates

Settings > Updates displays the installed version, availability, plain-text release notes, platform-specific artifact and manual check. All supported packaged distributions can check and open the official release page. The separate native download/install/retry/defer controls are reserved for a future signed Windows x64 NSIS path. Development and ordinary verification profiles never connect to an update feed.

The native installation trust gate remains deliberately closed. A reviewed publisher trust configuration and real native installation validation are required before activation. Manual release discovery runs at launch and every six hours, with an explicit check/retry available. The client selects newer normal releases, and preview users may also receive newer previews. Manual discovery validates published asset metadata; the separately gated native path additionally validates the native manifest and rechecks SHA-256/SHA-512 before applying. The workspace and live account storage are flushed before installation. An old 0.1.0 build must be replaced manually once to acquire working update discovery.

Checksums establish integrity, not independent publisher identity. No unsigned production updater activation, update server, credentials, or paid service is introduced here.

### Artifact trust and manual updates

Official tagged releases require a GitHub-hosted SLSA provenance attestation for the exact `SHA256SUMS.txt` inventory before publication. Verification binds the manifest to the expected repository, release workflow, tag and source/signer commit. Every listed asset is then checked by SHA-256. A digest alone proves integrity, not origin; GitHub provenance adds build identity but is not Windows Authenticode or macOS Developer ID signing. It does not protect against a compromised maintainer account, reviewed source or authorized workflow.

Use only the official repository's release page, select the intended platform and version, and obtain its exact reviewed commit SHA. With Node.js 24 and a current authenticated GitHub CLI from a trusted installation, run the verifier from a trusted checkout:

    node scripts/release-trust.mjs verify <downloaded-artifact> <SHA256SUMS.txt> <vVERSION> <40-character-commit-sha>

Do not run a file if provenance or checksum verification fails. The verification command does not execute it. For unsigned builds, OS warnings remain applicable; do not bypass operating system protections. Production NSIS updates remain disabled until a separately approved publisher trust policy and isolated upgrade verification exist.

**Portable update and rollback:** close all IdleProject windows and background processes normally, and make a private offline backup of the complete IdleProject-data directory. Keep the previous executable. The optional staging command verifies provenance and checksum before copying the new version next to the previous executable; it rejects overwrites, downgrades and unintended normal-to-preview transitions and never launches the app:

    node scripts/release-trust.mjs stage-portable <downloaded-portable.exe> <SHA256SUMS.txt> <vVERSION> <40-character-commit-sha> <previous-portable.exe>

Launch the new executable only after successful staging. Copying is not atomic on all filesystems: an interrupted copy may leave an incomplete executable, which must not be run. If the update fails, close it and retain the new profile separately before restoring the pre-update backup with the old executable. Do not assume an older version can read a newer profile. Rollback is manual, not an automatic downgrade. Never upload IdleProject-data, which may contain session credentials; encryption can be device/user-bound.

macOS DMGs remain manual: production auto-update requires appropriate signing/notarization and a ZIP target with matching update metadata. Linux AppImage remains manual: runtime and filesystem/executable permissions (including FUSE where required) vary across distributions. Keep the sandbox and OS security controls enabled. No certificate or paid service is introduced.

Maintainer security: use least-privilege workflow tokens, SHA-pinned actions and 2FA. Recommended repository-level protections include protected main and version-tag rules, required checks, restricted release write access and immutable releases where available. These repository settings are separate from the in-repository release gate; owner approval is still required. A manual Dependency security workflow dispatch exercises provenance with a synthetic fixture, not a release or signing of binaries.

### Isolated upgrade verification

A manual Build distribution dispatch with upgrade_probe=true builds two synthetic Windows versions in a disposable GitHub-hosted runner, without tagging, publishing or changing the tracked version. It tests real Portable replacement and offline rollback, and a real per-user NSIS installation and upgrade. The probe verifies persisted workspace and backup integrity, distinct persistent cookies and localStorage for two synthetic accounts, exact runtime versions and graceful shutdown. The upgrade-only probe requires a temporary fixture directory, explicit verification flag, nonce and matching fixture version; it must never use a live profile. Native production feed activation remains disabled; these manual installer and Portable tests do not establish that native automatic installation, publisher signing or real release feeds work.


### Continuous releases

Every PR that changes distributed application source, bundled assets, packaging configuration or production dependencies must prepare a higher SemVer version with meaningful changelog notes before merging. Use `pnpm release:prepare <version>` after writing the Unreleased section. Changes only to documentation, tests, workflow files or the independently refreshed game catalog do not require a release unless an explicit version increment is included.

After exact main-push CI, CodeQL and dependency audit succeed, Activate release creates a version tag on that commit, never retargeting an existing tag and dispatches the Release workflow for that tag. The workflow validates the version and commit, packages every supported target, validates checksums and SBOMs, attests the inventory and publishes a complete GitHub Release. A failed check never publishes. Existing tags are never moved. If a release run fails, inspect and rerun the existing tag workflow; do not replace a published tag or release. Tag creation alone is not proof of publication.

### In-app update discovery

Packaged Windows Setup/Portable, macOS x64/arm64 and Linux x64 check the official GitHub release inventory at startup and periodically, with a manual check in Settings / Updates. Release version/channel, platform metadata, asset names, sizes and SHA256 digests are checked against the GitHub API. The UI displays the appropriate package and release notes, with a button opening the official tag release page. The update checker does not automatically download or execute unsigned binaries. Back up the profile offline before manually updating, and verify provenance and checksums as described above. Native auto-install remains disabled until publisher signing and its trust path are validated. Unsuffixed releases use the normal channel; previews can graduate to a newer normal release. Users of v0.1.1 can detect the transitional v0.1.2-beta.1 and then upgrade to v0.1.2 or later.


### Release metadata

The distribution verification job assembles the exact platform artifacts, verifies the Windows NSIS blockmap, generates deterministic release notes from the current version's changelog, and emits SHA-256 checksums for all assets. The Windows NSIS manifest is YAML-compatible JSON: `latest.yml` for stable versions and `prerelease.yml` for explicitly suffixed preview versions. Platform-specific `update-<channel>-<platform>.json` manifests identify files, SHA-256/SHA-512, sizes and roles. The NSIS candidate manifest references only Setup, never Portable. Linux, macOS and Portable remain manual distribution paths; their metadata does not imply automatic installation support. The Windows manifest uses an explicit channel filename, not a claim that GitHub's prerelease flag automatically selects the correct feed.

Release notes accept short plain-text paragraphs and bullet lists grouped by simple headings; markup, links, mentions and control characters are rejected. Publication uses the version-specific notes file rather than automatically generated commit notes. Manual discovery uses the verified published metadata. Native automatic installation and signing remain gated. Blockmap structure/coverage and file digests are verified; this does not authenticate the publisher or prove differential installation.

Run pnpm verify:isolation after building to exercise the real UI and core in a temporary isolated profile. Run pnpm verify:performance after building for the synthetic multi-session benchmark. Neither command requires real game credentials. The repository is public for hosted quality and security checks; public beta and distribution still require owner approval.
