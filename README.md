[English](README.md) | [Português (Brasil)](README.pt-BR.md)

<img src="assets/icon.png" alt="IdleProject logo (Painel)" width="96" height="96">

# IdleProject

IdleProject is a desktop app for organizing browser-based idle games and keeping multiple accounts in separate, persistent sessions.

**[Download the latest release](https://github.com/melloxyz/IdleProject/releases/latest)**

## What you can do

- Group games into tabs using their web addresses. Each account keeps its own Chromium cookies and local storage.
- Arrange sessions in a grid, a single view, columns, rows, or a free layout. Mute, zoom, reload, or pop out each session independently.
- Monitor CPU and memory use, configure keyboard shortcuts and tray behavior, and keep the computer awake while sessions run.
- Import and export your workspace or game list. Choose light or dark mode and use the app in English, Brazilian Portuguese, Spanish, or Simplified Chinese.

IdleProject stores your workspace and session data locally. Game sites still connect to their own services.

## Download and supported platforms

Pick the package for your system under **Assets** on the [latest release page](https://github.com/melloxyz/IdleProject/releases/latest).

| Platform | Published package |
| --- | --- |
| Windows x64 | Setup installer (`-setup-x64.exe`) or Portable executable (`-portable-x64.exe`) |
| macOS Intel or Apple silicon | Disk image (`-mac-x64.dmg` for Intel, `-mac-arm64.dmg` for Apple silicon) |
| Linux x64 | AppImage (`-linux-x86_64.AppImage`) |

IdleProject is in 0.x development. In the [release history](https://github.com/melloxyz/IdleProject/releases), versions labeled **Pre-release** are preview builds for testing. Use the latest regular release for day-to-day use.

The packages are unsigned. See the [download and update guide](docs/distribution.md) for provenance and SHA-256 verification, platform limitations, and Portable backups. Keep your operating system's security protections enabled.

## Getting started

1. Open the app and choose **New tab** to add a game by its web address.
2. Choose **Add account**, give the session a name, and select **Start**.
3. Sign in on the game site inside that session. Add another account to keep a separate sign-in for the same game.

Packaged builds check GitHub for releases and link to the matching download under **Settings → Updates**. Download and install updates manually. The guide covers [manual updates and rollback](docs/distribution.md#update-manually).

## Local development

Install Node.js 24 and make sure Corepack is available. The commands use pnpm 10.34.0, as pinned in [`package.json`](package.json).

```sh
git clone https://github.com/melloxyz/IdleProject.git
cd IdleProject
corepack pnpm@10.34.0 install --frozen-lockfile
corepack pnpm@10.34.0 dev
```

Run the relevant checks before opening a pull request.

```sh
corepack pnpm@10.34.0 lint
corepack pnpm@10.34.0 test
corepack pnpm@10.34.0 typecheck:node
corepack pnpm@10.34.0 typecheck:web
corepack pnpm@10.34.0 build
```

The desktop shell uses Electron and React. Shared TypeScript reducers manage workspace state. For session changes, run `corepack pnpm@10.34.0 verify:isolation` after building to exercise cookie and local storage isolation with a temporary profile.

## Contributing

Fork the repository and submit a pull request to `main`. Keep the change focused and explain what changed, how to test it, and which checks you ran. Add an entry under **Unreleased** in the [changelog](CHANGELOG.md) for user-facing changes. The [release guide](docs/distribution.md#release-maintenance) covers versioning and publication.

## Reporting problems

Search [GitHub Issues](https://github.com/melloxyz/IdleProject/issues) before opening a report. Include the IdleProject version, operating system and architecture, package type, steps to reproduce, and expected and actual behavior. Remove personal information from logs and screenshots. Keep session data and profile folders private.

## License

IdleProject is maintained independently by melloxyz and released under the [MIT License](LICENSE). It began as a fork of [Idle Manager by MatheusBBarni](https://github.com/MatheusBBarni/idle-manager) at upstream commit `c5e09fba22c64f79b5672d22dbb617cb4ea03e04` (v0.5.2). The original copyright and permission notice are preserved in the license.
