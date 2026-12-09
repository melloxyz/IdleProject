# Developer UI Inspector (DI1 local candidate)

This experimental source-only tool is not part of the distributed app runtime. It is off in ordinary development, preview and production. It never inspects game DOM, injects into game views, adds IPC, captures screenshots, exports content or contacts an external service.

## Launch (Windows candidate)

- Normal development: `corepack pnpm@10.34.0 dev`.
- Explicit inspector development: `node scripts/dev-inspect.mjs`.
- Pure and config tests: `node --test --test-concurrency=1 devtools/ui-inspector/*.test.mjs`.
- Isolated synthetic native fixture: `node devtools/ui-inspector/verify-native.mjs`.
- Actual app focused fixture: `node devtools/ui-inspector/verify-app.mjs` (uses a separate temporary build and profile).

The launcher creates a fresh OS temporary directory and uses the existing Windows portable profile guard before the Electron single-instance lock. It does not copy the normal profile. The dedicated config requires opt-in, development serve, Windows and an empty dedicated temporary directory. Non-Windows launch fails closed until equivalent isolation is implemented and verified. The temporary visual profile is not automatically deleted; it may contain developer-created data. Use synthetic data only for acceptance.

The toolbar starts inactive. Select enables single selection, Multi toggles elements, Area draws a rectangle (Shift appends regions), Parent/Child navigate the last selection, Clear clears, Move changes the toolbar corner, Escape exits. Ctrl+Shift+U toggles the mode in the shell, including an open modal; this reserves the chord in the dedicated development session (could override a developer's custom shortcut). Keyboard Enter selects the focused element and arrows navigate. The inspector owns only its overlay DOM and transient references/geometry. No source identity, notes or persistence are implemented.

The separate dev config marks shell stage/frame/header anchors only while serving; if expected Stage anchors change, it fails closed. Drag regions intersecting embedded game holes are rejected. Direct portal hits may overlap dormant native game rectangles; this is geometry only and not a capture guarantee. Native WebContentsView input remains native and is never intercepted. Do not point at a game for inspection.

Vite listens on loopback starting at port 5188, can select another free port, allows only the worktree and resolved dependency directory, and disables HMR/Fast Refresh in this dedicated mode to preserve the existing script CSP. Restart the dev session for code changes; ordinary dev configuration is unchanged. The fixture output is separate from the production out/main and out/preload directories.

## Acceptance status

Local candidate only. 9/9 focused pure/config tests, synthetic Electron selection/native view continuity fixture, actual dev app Games Hub and HeroUI modal/shortcut/selection fixture, full application lint/types, 776 passed/1 platform skip (88 suites), production bundle marker scan, actual Windows unpacked ASAR scan and SDK two pack/verify examples passed. Initial fixture launcher/port/argument problems corrected. Full production native regression failed at existing Companion automatic inventory refresh (source unchanged); not established as DI1-related and not waived. Full retry and short benchmark deferred due RAM. Real menu, SVG, rectangular clipping, zoom, scroll, resize and pointer cancellation fixtures passed. Pseudo-elements, complex clipping, physical DPI and complete native-view integration remain limited or unverified. Visual owner approval recorded on 2026-12-09. No new dependencies or change to release policy. Root package.json is unchanged; no inspector source or runtime markers in examined ASAR. No version bump, commit, push, merge, or release authorized. Do not proceed to DI2 until the separate gates pass and owner approves.

22:10 continuation: native SVG/rectangular clipping/scroll/resize/zoom/cancellation fixture and actual HeroUI menu baseline/focus/selection/Escape fixture PASS. Physical OS DPI and complex clipping remain unverified. Packaged full retry deferred by RAM guard; prior Companion timeout not waived. Visual session opened for owner feedback (historical; owner approved on 2026-12-09).

2026-12-09: owner visual approval recorded. Existing ASAR runtime files match current compiled runtime byte-for-byte. Full packaged regression/benchmark still gated by RAM and prior Companion refresh failure. Root package.json was the sole release-version-triggering change before the approved source-only adjustment.

Delivery strategy approved: invoke the launcher and fixtures directly with Node; explicit static lint/config tests on both CI platforms and Windows-only Electron fixtures in existing Quality jobs. No root package or release-policy changes. Hosted CI is not yet executed.
