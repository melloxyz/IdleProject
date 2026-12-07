# IdleProject website

From `site/`, run `npm ci`, `npm run build`, then `npm run preview -- --port 4173`. Open [the production preview](http://127.0.0.1:4173/IdleProject/). Use `npm run dev` while editing.

The static output is in `dist/`. GitHub Pages serves the project under `/IdleProject/`. Vite builds separate directory indexes for `/`, `/docs/`, `/pt-br/`, and `/pt-br/docs/` under that prefix. Home and docs load separate entry bundles. The guide content lives under `content/` and its section IDs are shared across translations. The download selector queries GitHub’s latest public release when the visitor approaches it or loads `#download` directly. The official release link is always available.

Run `npx playwright install chromium --only-shell` if Chromium is missing, then `npm test` after building. To include the live GitHub check, run `$env:IDLEPROJECT_LIVE_RELEASE = '1'` in PowerShell before the test command.

The home benchmark is a snapshot of the recorded short Windows run in [the benchmark history](../docs/performance-results.json). Update [the snapshot](content/performance.json) only when replacing that cited run. The browser suite checks the numbers against the repository history.

The header reads the public GitHub star count. When the API is unavailable, it shows the dated value from [the repository snapshot](content/repository.json). Refresh the snapshot with `gh api repos/melloxyz/IdleProject --jq '.stargazers_count'` and record the date of that check.

## Reproduce the screenshots

1. Check the [latest public release](https://github.com/melloxyz/IdleProject/releases/latest). On Windows, download its Portable executable and checksum manifest into a fresh writable scratch directory. Follow the [release verification guide](../docs/distribution.md#verify-a-download). Run the verified executable from that directory with normal OS protections. Confirm it creates its own adjacent `IdleProject-data/` profile. Keep your everyday profiles and accounts separate.
2. From `site/`, run `npm run demo`. The demo serves its bundled files on `127.0.0.1:4217`. Its pages use local assets and fixed fictional data. The pilot control stores the selected fixture name in each browser session’s local storage.
3. In IdleProject, set the app language to English. Use **New tab → Add by URL** to create **Orbital Foundry** at `http://127.0.0.1:4217/`. Add **Atlas** and **Vega**. Start both, select **Columns**, and choose the matching pilot in each session. For `workspace-dual`, collapse the sidebar and frame both sessions.
4. For `session-detail`, keep both sessions in Columns, expand the sidebar, and narrow the app window. Crop to the Atlas pane including its colored header. The narrower pane makes the demo text legible on mobile.
5. Add **Tidal Terrarium** at `http://127.0.0.1:4217/?game=terrarium`. Start the account **Nova**. Switch between the two tabs in the app. For `tab-switch`, capture Tidal Terrarium with both tabs visible and the sidebar collapsed.
6. Frame the app above its bottom status strip. The status strip and expanded sidebar can display machine telemetry. Check everything visible, including tabs, URL bars, dialog content, and any background. Keep the Games Hub closed during capture because its catalog can show real games.
7. Convert the frames to WebP and replace the matching files in `public/media/`. Update each entry’s captured version, dimensions, and bilingual alt text in [`screenshots.json`](screenshots.json). Keep the IDs and filenames stable. Run `npm run build` and review the new images in the preview. The home and guide read the manifest, so the components need no edits for a capture refresh.

The current frames were captured with verified Windows Portable `v0.4.27`. If a later public version cannot show the demo safely with the supported controls, record the blocker. Keep each frame attributed to its actual capture version.

## Documentation plan

- **Sessions** covers account sessions, tab switching, and workspace layouts.
- **Extensions** covers the published catalog, installation, permissions, and removal.
- **Contributing** covers development prerequisites, validation commands, and where to propose changes.

Write and verify each section in both languages before adding it to the guide navigation.
