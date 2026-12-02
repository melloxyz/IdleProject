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

Requirements: Node.js 20+ (Node.js 24 tested), pnpm 10.

    corepack pnpm@10.34.0 install --frozen-lockfile
    corepack pnpm@10.34.0 test
    corepack pnpm@10.34.0 run typecheck:node
    corepack pnpm@10.34.0 run typecheck:web
    corepack pnpm@10.34.0 build
    corepack pnpm@10.34.0 dev

Electron provides native WebContentsView instances and persistent partitions per account. React, HeroUI, Tailwind CSS and Zustand form the shell. Shared TypeScript reducers contain workspace rules. The isolation verification command tests distinct cookies and localStorage.

## Distribution and privacy

The project is independent and has no configured remote update feed or published installer. Core operation is local-first; game websites communicate with their own services. Automatic updates and release publishing are disabled until an independent distribution channel is configured.

## Credits and license

The initial codebase is derived from [Idle Manager by MatheusBBarni](https://github.com/MatheusBBarni/idle-manager), upstream commit c5e09fba22c64f79b5672d22dbb617cb4ea03e04 (v0.5.2), used under the MIT License. Thanks to the original author and contributors for the session-isolation foundation and browser-like UI.

IdleProject is independently maintained by melloxyz and is not affiliated with the original project. The original copyright and permission notice are preserved in [LICENSE](LICENSE).
