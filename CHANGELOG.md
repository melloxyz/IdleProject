# Changelog

All notable project changes are recorded here. Versioning follows semantic versioning, with 0.x reserved for pre-stable development.

## [Unreleased]

## [0.4.39] - 2026-12-31

### Changed
- Feature PokeIdle.io, pokeAFK.io and Idle Poke Moon in the Official Catalog, with separate actions to play, read the game terms and support IdleProject through a referral.
- Apply each game's local account and session limits while preserving existing profiles and allowing games to be added by URL.

### Security
- Update packaging dependencies to address high-severity advisories.

## [0.4.38] - 2026-12-19

### Added
- Open the verified official Windows x64 Setup download directly from the update screen, with the official release page still available.
- Show bundled release notes when a newer installed version opens with an existing profile, and remember the acknowledgement so the notice does not repeat.

### Changed
- Simplify in-place updates: install the new Setup over the existing installation using the same location and scope; keep the existing account and session profile.
- Keep installation manual and publisher protections enabled. Back up your profile and exit IdleProject before running Setup. Portable, macOS and Linux retain their manual update paths.

## [0.4.37] - 2026-12-18

### Added
- Add a dedicated Performance Center with application and account metrics, process attribution, bounded history, and per-game summaries.
- Add reviewed cache maintenance for eligible closed accounts, preserving authentication and storage and leaving active accounts untouched.
- Add configurable compact performance indicators and direct navigation from the status bar.

### Changed
- Use bounded native process measurements with stable identities, explicit coverage and freshness, and no periodic shell sampling when hidden or minimized.
- Distinguish unavailable metrics and GPU-process measurements from hardware GPU utilization, VRAM, or FPS. Working set is not unique physical memory.

### Fixed
- Invalidate stale readings when account topology or native window lifecycle changes and verify account isolation through cache maintenance.

## [0.4.36] - 2026-12-15

### Changed
- Restore the application and release-validation baseline preceding the AS1?AS4 initiative, while retaining the developer UI Inspector and official website.
- Rename Games Hub to Catalog and expose dedicated game-specific Mods navigation, including installed Mods and Marketplace, outside Settings.
- Preserve running game sessions and return to the same native game view when navigating between pages.

### Fixed
- Read inherited account cleanup and Mod revocation records from published profiles, finish pending operations before exposing affected sessions, and preserve unrelated accounts and permissions.

### Release readiness
- This is an unpublished development candidate. Prior published release history remains intact. The restored baseline does not reinstate the retired security initiative; compatibility and release acceptance are evaluated separately.

## [0.4.34] - 2026-12-11

### Security
- Harden Mod authorization and revocation against stale approvals, interrupted persistence and in-flight provider results. Recover recorded revocation intents before restoring grants on startup.
- Bound outstanding provider operations even when cancellation does not immediately stop the provider.
- Revalidate reviewed package identity and authorization at the final persistence boundary. Signed Marketplace updates retain explicit review and require fresh consent.

### Changed
- Extend synthetic security regression coverage for native Companion reads and controls, package updates, account isolation, signed catalog transactions and the absence of development Inspector features in ordinary packages.

### Known limitations
- A complete storage write failure cannot durably record a revocation. Runtime access is denied and the failed operation is reported; recover pending intents before downgrading to older builds.

## [0.4.33] - 2026-12-10

### Security
- Harden account session cleanup so interrupted or failed removal is retried before affected accounts can reopen. Clear only the selected account or deleted tab, preserving other sessions.
- Prevent deleted account identities from being restored by workspace backup recovery.
- Minimize recognized credential-bearing URL metadata in persisted workspaces and exports without changing live game navigation. Preserve ordinary public and referral parameters where possible.

### Changed
- Import workspace metadata with fresh account identities and closed sessions. Imported accounts require login again; existing browser session data is not silently reused or deleted.
- Expand synthetic privacy and recovery regression coverage across Windows and Linux, including isolated authentication, delayed responses, service workers, exports and application-owned request projections.

### Known limitations
- On Windows, deeply nested Portable folders can prevent Chromium Cache Storage writes. Prefer a short folder near the drive root. The existing account storage location and partition identities are unchanged.

## [0.4.32] - 2026-12-10

### Changed
- Expand Electron security regression coverage with actual same-document subframe IPC rejection, cross-origin frame isolation, and runtime content security policy checks.
- Produce structured verification results without reporting synthetic cookie or storage values; reject missing or failed required scenarios.
- Reuse the existing IPC authorization policy in real Electron test fixtures without changing production renderer permissions.

## [0.4.31] - 2026-12-08

### Fixed
- Improve best-effort support report redaction for quoted credentials, cookie headers, IPv6 addresses, paths containing spaces and invisible control characters. Reports still require manual review.
- Restore keyboard focus to the originating control after closing the Help and Support dialog.

### Changed
- Expand synthetic support acceptance coverage for public report categories, clipboard failure, explicit consent, keyboard navigation and contextual diagnostics. Add failure-only diagnostics to existing native reliability checks without weakening assertions.

## [0.4.30] - 2026-12-08

### Added
- Add a separate security reporting action in the Help and Support center. Open the official repository Security page only on request, with no automatic report collection, copying or submission.
- Document confidential vulnerability reporting and maintainer triage. Classify public feedback forms by category and initial triage status, and track release-bound fixes until publication.

## [0.4.29] - 2026-12-08

### Added
- Offer an optional public GitHub issue handoff with an exact reviewed Markdown report, explicit public acknowledgment and fixed official form destinations. Local reports remain the default.
- Add public forms for bug reports, feature requests and general feedback. Copy reviewed content before opening the browser, with explicit retry and local fallback. Issue submission remains manual.

## [0.4.28] - 2026-12-07

### Added
- Prepare local support reports with optional bounded diagnostics, verified public extension versions and minimal app metadata. Optional data is off by default.
- Review sanitized plain text or JSON reports before copying or saving the exact reviewed content locally. No automatic submission or screenshot capture.

## [0.4.27] - 2026-12-07

### Added
- Add a localized Help and Support center, contextual recovery guidance and guided local feedback drafts with optional minimal diagnostic context and review. No automatic submission, persistent drafts or telemetry.

### Fixed
- Validate release notes with the distribution parser before version preparation writes files and during CI, preventing invalid release metadata from reaching publication.

## [0.4.26] - 2026-12-06

### Added
- Add a localized Help & Support center, contextual recovery guidance and guided local feedback drafts with optional minimal diagnostic context and review. No automatic submission, persistent drafts or telemetry.

## [0.4.25] - 2026-12-05

### Added
- Add stable local diagnostic identifiers, severity classifications, localized recovery messages and bounded error reporting for core, updater, extensions and catalog operations. No telemetry or remote reporting.

## [0.4.24] - 2026-12-05

### Added
- Provision the reviewed Marketplace public trust root and enable authenticated catalog discovery.

## [0.4.23] - 2026-12-05

### Added
- Prepare PokeIdle Companion 0.3.1 and explicit Marketplace migration from reviewed historical local packages, with exact legacy digests and reset of existing permissions.

## [0.4.22] - 2026-12-05

### Added
- Implement reviewed Marketplace downloads, installation and updates with native confirmation, persistent provenance, revocation and expiry enforcement. Production access remains disabled until trust-root provisioning.

## [0.4.21] - 2026-12-05

### Added
- Add read-only Marketplace browsing, installed extensions, update candidates and developer resources in the Extension Center, with Games Hub entry and four locales.

## [0.4.20] - 2026-12-05

### Added
- Implement the main-process authenticated Marketplace catalog service, signed key delegation, bounded transport and durable trust history. Production access remains disabled until trust-root provisioning.

## [0.4.19] - 2026-12-05

### Added
- Define and validate the Community Marketplace catalog contract, including compatibility, freshness, identity and revocation rules. No runtime marketplace is enabled yet.

## [0.4.18] - 2026-12-04

### Changed
- Isolate account and aggregate resource metric subscriptions from the sidebar and status bar controls; update metric labels only when their formatted values change.

## [0.4.17] - 2026-12-04

### Security
- Update the build-tool dependency override for cross-spawn to 7.1.1 to address GHSA-w3gc-668g-rf8f.

## [0.4.16] - 2026-12-04

### Changed
- Extend the synthetic reliability suite to verify that a native setting confirmation cannot dispatch after the Companion panel closes.

## [0.4.15] - 2026-12-04

### Added
- Add a synthetic offline rule simulator with integer gold accounting, bounded rule evaluation, cooldown and audit results; no live market data or transaction execution.

## [0.4.14] - 2026-12-04

### Added
- Add Companion dashboard v4 automatic ordinary backpack category collection with bounded read-only quantities and loaded sprites, independent inventory cadence and consent. Legacy v2/v3 visible market scopes remain available; automatic market integration is pending.
- Add automatic read-only RMT gold transaction history (first-page pilot), separate one-minute cadence and expiring scoped cache.
- Show automatic RMT catalog minimums in gold for the currently selected native catalog, separately from transaction history; preserve existing filters.
- Refine RMT browsing with public item sprites, local search, category filters, price sorting, list/cards and a shared bounded sprite cache.
- Refine Companion with compact overview, Hunt, Inventory and RMT sections and fixed monitoring controls; retain bounded decoded public sprite assets across inventory sweeps.
- Add an opt-in native automation settings pilot with SDK dashboard v7 read-only and v8 explicitly confirmed native switches, gated by observed VIP eligibility; no direct game protocol writes or claimed server acknowledgement.

## [0.4.13] - 2026-12-04

### Added
- Add SDK-validated dynamic dashboard packages, independently versioned PokeIdle Companion installation, and per-account 1-second or 5-second read-only refresh.

## [0.4.12] - 2026-12-04

### Added
- Add opt-in built-in PokeIdle read-only monitoring with persisted account-scoped consent, automatic five-second refresh on reopening, pause and manual refresh.

## [0.4.11] - 2026-12-04

### Added
- Add the PokeIdle Hunt Analyzer preview with game-reported session totals and hourly rates, bounded read-only synthetic verification, stale sample handling and labeled example data.

## [0.4.10] - 2026-12-04

### Changed
- Start new accounts with audio muted; show red muted and green enabled audio controls.
- Confirm permanent game tab removal, stop its accounts and clear their isolated sessions rather than archive the tab.

## [0.4.9] - 2026-12-04

### Added
- Add the native PokeIdle Companion preview with direct full-account view, return-to-game control, four locales, and verification-only HUD consent and read integration.
- Default eligible PokeIdle sessions to the game's native economy mode when the known enable control is available, respecting manual overrides within a document.

## [0.4.8] - 2026-12-04

### Added
- Add a verification-only PokeIdle HUD read adapter with bounded numeric projection, account-scoped authorization and synthetic Electron tests.

## [0.4.7] - 2026-12-03

### Added
- Add the local extension SDK, deterministic package builder, verification CLI and static panel example using the host validators.

## [0.4.6] - 2026-12-03

### Security
- Harden extension review metadata and stale native confirmations, reclaim stale capability leases and cache immutable verified panel projections.

## [0.4.5] - 2026-12-03

### Added
- Add the native extension settings center for reviewed local packages, per-account static panels, update and removal, in all four supported languages.

## [0.4.4] - 2026-12-03

### Added
- Add a main-only experimental read capability broker with account-generation leases and revocable registry authority; no public extension execution or game adapter.

## [0.4.3] - 2026-12-03

### Added
- Add a verification-only native extension renderer isolation experiment; installed extensions remain declarative-only.

## [0.4.2] - 2026-12-03

### Added
- Add an internal local native extension registry with reviewed data-only installation, version updates, account-scoped consent and atomic persistence. No public extension UI or execution yet.

## [0.4.1] - 2026-12-03

### Added
- Define and test a bounded declarative native extension manifest and in-memory package integrity contract; installation and execution remain unavailable.

## [0.4.0] - 2026-12-03

### Added
- Add public game suggestion and developer partnership forms, fixed community links and a curator publication guide.
- Validate every catalog asset and enforce monotonic inventory revisions in CI without locking the initial game list.

## [0.3.0] - 2026-12-03

### Added
- Open existing catalog game tabs and accounts, including archived tabs, without creating another account.
- Create explicitly named independent game tabs and isolated accounts from the Games Hub.
- Verify catalog account metadata, cookies and localStorage across complete application restarts.
### Fixed
- Prevent duplicate confirmed catalog launches, reject stale first-tab choices, and preserve a closed account if native view creation fails.
- Strengthen real artwork smoke-test diagnostics and visibility on Linux without disabling image assertions.

## [0.2.0] - 2026-12-03

### Added
- Add the integrated Games Hub with offline catalog discovery, search, category filters, game details, four locales and light/dark themes.
- Add a separately labeled partner section and maintainer-only cover metadata discovery, without runtime third-party image requests.
- Seed the catalog with four reviewed game listings, local optimized game-supplied WebP covers and themed fallbacks, and a clearly disclosed referral-first visit action with a non-referral alternative.
- Refine game details with responsive artwork, a prominent support CTA, source information, and bounded artwork retries.
- Launch catalog games inside isolated named accounts, with referral or official first navigation, exact tab reuse and canonical persisted URLs. Feature PokeIdle.io editorially.
- Open the Hub for empty or archived-only workspaces and keep running game sessions active behind it.
### Changed
- Open the Hub from the new-tab action and start manual URL entry without a prefilled game or referral. Catalog-to-workspace actions and community curation remain future milestones.

## [0.1.4] - 2026-12-03

### Added
- Add the internal hybrid Games Hub catalog engine with offline fallback, validated remote refresh, bounded image caching and restricted shell IPC. The Hub interface and game listings remain disabled.

## [0.1.3] - 2026-12-03

### Added
- Add the internal Games Hub catalog foundation with versioned validation, safe URL and referral metadata, and deterministic search and matching. The Hub interface and game listings are not enabled yet.

## [0.1.2] - 2026-12-03

### Fixed
- Confirm the exact new release draft with bounded retries before uploading verified artifacts.
- Publish ordinary development versions on the normal GitHub release channel.

## [0.1.2-beta.1] - 2026-12-03

### Changed
- Publish unsuffixed versions as normal releases, reserving prereleases for explicit preview suffixes.
- Allow preview clients to discover newer normal releases without opting normal clients into previews.

## [0.1.1] - 2026-12-03

### Changed
- Validated Windows, Linux and native macOS distribution with SBOM and checksum evidence.
- Added explicit version preparation, changelog checks and fail-closed draft release publication.
- Added platform and channel metadata, release notes and NSIS blockmap validation.
- Added user-controlled Windows updater flow and an Updates settings tab; production activation remains gated.
- Require verified GitHub build provenance before release publication and provide safe manual artifact verification and Portable staging.
- Add explicit download cancellation and isolated Windows upgrade verification.
- Adopt Painel as the official application icon.
- Check for updates on all supported distribution targets and open the verified official release page without executing unsigned installers.
- Automatically publish versioned main changes after exact CI and security checks, with release provenance.

## [0.1.0] - 2026-12-02

Initial independent internal baseline. Not a public stable release.

### Added
- Windows Setup and Portable distribution, pinned toolchain and CI/release quality gates.
- Runtime IPC and remote content security boundaries.
- Atomic encrypted workspace storage, rotating backup, safe import and legacy recovery.
- Bounded renderer crash recovery and local privacy-conscious diagnostics.
- Reproducible synthetic multi-session benchmarks and reduced redundant native view operations.
- Real Electron UI integration covering game/account creation, starting sessions, layouts, theme, workspace import/export and runtime version.

### Changed
- Updated Electron and build dependencies; known dependency audit findings addressed.
- PokeIdle is the default game suggestion; custom game URLs remain supported.
- Adopted a single app version from package.json with 0.x releases treated as prereleases.

### Pending
- Community extensions, SDK and game discovery hub are not implemented.
- Hosted CI, code signing and public release approval remain outstanding.
