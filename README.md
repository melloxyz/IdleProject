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

The project is independent and has no configured remote update feed or published installer. Core operation is local-first; game websites communicate with their own services. Automatic updates are disabled. A release workflow exists but requires an explicit matching Git tag and a configured repository.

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

CI runs lint, unit tests, typecheck, build and real Electron UI integration, isolation, persistence and recovery on Windows and Linux. Manual Build distribution creates artifacts on Windows, Linux and macOS Intel/ARM without publication. Release runs only for an exact version tag on main history, blocks high/critical dependency audit findings, builds all platforms, validates the expected assets, generates SHA256SUMS.txt and publishes a draft only after assets are uploaded. SBOMs describe npm source/build dependencies including Electron and bundled renderer dependencies, not a full binary inventory. Automatic app updates remain disabled. Artifacts are unsigned until signing is configured; hosted workflow execution requires an independent GitHub repository. Do not publish vulnerable builds.

## Versioning

The app follows semantic versioning (MAJOR.MINOR.PATCH). The canonical version is the version field in package.json; Electron reports that same version to the interface and the distribution filenames derive from it. The first internal baseline is 0.1.0. During initial development, 0.x versions are not stable public releases. Increment PATCH for fixes and MINOR for feature milestones. The first stable public release will be 1.0.0 only after explicit approval. Optional alpha, beta or rc suffixes identify test candidates. Git tags use v followed by the exact package version. All 0.x and suffixed releases are marked as prereleases by CI. See CHANGELOG.md for recorded milestones.

Run pnpm verify:isolation after building to exercise the real UI and core in a temporary isolated profile. Run pnpm verify:performance after building for the synthetic multi-session benchmark. Neither command requires real game credentials. Keep the repository private until the owner approves general testing.
