<p align="center">
  <img src="assets/icon.png" width="96" height="96" alt="IdleProject logo">
</p>
<h1 align="center">IdleProject</h1>
<p align="center">A desktop app for organizing browser-based idle games and running each account in its own session.</p>
<p align="center"><a href="README.md">English</a> · <a href="README.pt-BR.md">Português (Brasil)</a></p>
<p align="center"><strong><a href="https://github.com/melloxyz/IdleProject/releases/latest">Download IdleProject</a></strong></p>
<p align="center">
  <a href="https://github.com/melloxyz/IdleProject/releases/latest"><img src="https://img.shields.io/github/v/release/melloxyz/IdleProject" alt="Latest release"></a>
  <a href="https://github.com/melloxyz/IdleProject/actions/workflows/ci.yml"><img src="https://github.com/melloxyz/IdleProject/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI on main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/melloxyz/IdleProject" alt="MIT license"></a>
</p>

## Overview

IdleProject gives players who juggle several idle games or accounts one desktop workspace. Add a game by URL and return to the same sign-in when you reopen an account.

- Organize games in tabs and keep each account's cookies and site data in its own persistent session.
- Arrange sessions side by side or in a grid. Mute, zoom, reload, or pop out each session independently.
- Monitor CPU and memory use, set keyboard shortcuts, and import or export your workspace.

## Performance benchmarks

Review measured CPU, memory and session continuity on documented hardware, with reproducible commands and raw evidence in the [performance benchmark report](docs/performance.md). Results are synthetic and not a guarantee of real-game resource use.

## Download and supported platforms

Choose your package under **Assets** in the [latest public release](https://github.com/melloxyz/IdleProject/releases/latest).

- **Windows (x64)** — Setup installer (`-setup-x64.exe`) or Portable executable (`-portable-x64.exe`).
- **macOS** — Disk image for Apple silicon (`-mac-arm64.dmg`) or Intel (`-mac-x64.dmg`).
- **Linux (x64)** — AppImage (`-linux-x86_64.AppImage`).

The packages are unsigned. See the [download and update guide](docs/distribution.md) for verification, updates, and rollback.

### First steps

1. Open IdleProject, select **New tab**, and enter the game's URL.
2. Select **Add account**, name the account, and choose **Start**.
3. Sign in to the game in that session. Repeat for each account you want to use.

See [session data and security checks](docs/sessions.md) for what stays on your device and how to clear one account.

### In development

IdleProject is in 0.x development. The upcoming Catalog and Mods navigation introduces dedicated pages for discovering games and managing game-specific Mods outside Settings. See the [Mod center guide](docs/extensions/CENTER.md). Browser Extensions are a separate planned capability. These navigation changes are unreleased. See the [changelog](CHANGELOG.md) for changes on `main`. Builds marked **Pre-release** in [release history](https://github.com/melloxyz/IdleProject/releases) are previews.

## Development and contribution

Install Node.js 24 and make sure Corepack is available. Run these commands from the repository root.

```sh
corepack pnpm@10.34.0 install --frozen-lockfile
corepack pnpm@10.34.0 dev
```

Run the test suite with `corepack pnpm@10.34.0 test`.

Open pull requests against `main` and use the [pull request checklist](.github/PULL_REQUEST_TEMPLATE.md). See the [interface design guide](DESIGN.md), [extension architecture and boundaries](docs/extensions/CONTRACT.md), and [Extension SDK guide](docs/extensions/SDK.md).

## Support, license, and credits

Search or report problems in [GitHub Issues](https://github.com/melloxyz/IdleProject/issues). Include the app version, operating system, package type, and steps to reproduce. Remove personal information from logs and screenshots.

IdleProject is independently maintained by melloxyz under the [MIT License](LICENSE). It began as a fork of [Idle Manager by MatheusBBarni](https://github.com/MatheusBBarni/idle-manager) at [upstream commit `c5e09fb` (v0.5.2)](https://github.com/MatheusBBarni/idle-manager/commit/c5e09fba22c64f79b5672d22dbb617cb4ea03e04). The license preserves the original copyright and permission notice.
