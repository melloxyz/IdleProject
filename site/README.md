# IdleProject website

From `site/`, run `npm ci`, `npm run build`, then `npm run preview -- --port 4173`. Open [the production preview](http://127.0.0.1:4173/IdleProject/). Use `npm run dev` while editing.

The static output is in `dist/`. GitHub Pages serves the project under `/IdleProject/`. Vite builds separate directory indexes for `/`, `/docs/`, `/pt-br/`, and `/pt-br/docs/` under that prefix. Home and docs load separate entry bundles. The guide content lives under `content/` and its section IDs are shared across translations. The download selector queries GitHub’s latest public release when the visitor approaches it or loads `#download` directly. The official release link is always available.

For a separate local test port, set `IDLEPROJECT_SITE_TEST_PORT`. Run `npx playwright install chromium --only-shell` if Chromium is missing, then `npm test` after building. To include the live GitHub check, run `$env:IDLEPROJECT_LIVE_RELEASE = '1'` in PowerShell before the test command.

The documentation header reads the public GitHub star count. When the API is unavailable, it shows the dated value from [the repository snapshot](content/repository.json). Refresh the snapshot with `gh api repos/melloxyz/IdleProject --jq '.stargazers_count'` and record the date of that check.

## Reproduce the screenshots

1. Check the [latest public release](https://github.com/melloxyz/IdleProject/releases/latest). On Windows, download its Portable executable and checksum manifest into a fresh writable folder. Follow the [release verification guide](../docs/distribution.md#verify-a-download). Run the verified executable with normal OS protections. Confirm it creates its own adjacent `IdleProject-data/` profile. Keep everyday profiles, games and accounts out of the capture.
2. From `site/`, run `npm run demo`. The fixture runs at `http://127.0.0.1:4217/` with local assets and fictional data. Use `IDLEPROJECT_CAPTURE_DEMO_PORT` if that port is occupied. Each session saves its selected pilot in its own game storage.
3. Add **Orbital Foundry** via **New tab → Add by URL** and point it at the local fixture. Add and start fictional accounts **Atlas** and **Vega**. Select **Columns**, choose the matching pilot in each fixture and collapse the sidebar. Capture both panes with the tab bar for `workspace-dual`. Use a narrower window and crop Atlas’s pane, starting at the colored account header, for `session-detail`.
4. Add **Tidal Terrarium** at the same local URL with `?game=terrarium`. Create and start **Nova**, select Nova in the fixture and capture this game with both game tabs visible for `tab-switch`. Switch back to Orbital Foundry with Atlas selected and choose **Single panel** for `overview`.
5. In **Settings → Extensions**, select **Installed**. Capture only the dialog for `extension-center`. Leave the profile empty and avoid the online catalog view. The v0.4.31 dialog was captured in Portuguese.
6. Crop the window above the status bar and omit machine telemetry. Inspect each frame for unintended game brands, accounts, personal details and other windows. Convert the frames to WebP in `public/media/`. Keep IDs and filenames stable. Update the captured release, actual pixel dimensions and descriptive EN/PT-BR alt text in [`screenshots.json`](screenshots.json).
7. Run `npm run build` and check the home, tabs, viewer and guide in the production preview. The build verifies all five screenshot assets and bilingual metadata. If a future release cannot show a scenario safely, document the blocker and keep each retained capture attributed to its actual release.

The five frames in this build were captured with the public Windows Portable **v0.4.31**, verified against the release checksum manifest.

## Documentation plan

- **Sessions** covers account sessions, tab switching, and workspace layouts.
- **Extensions** covers the published catalog, installation, permissions, and removal.
- **Contributing** covers development prerequisites, validation commands, and where to propose changes.

Write and verify each section in both languages before adding it to the guide navigation.
