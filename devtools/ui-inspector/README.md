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


## DI2 source and element metadata (candidate)

Open Details while selection mode is active. Select an element or area; use Prev/Next for multiple selections, Refresh for a new snapshot, and Move to change the toolbar/panel corner. Escape or Clear discards the selected snapshot; closing Details hides and clears the current snapshot. Source labels: Direct JSX means the marker matches a registered intrinsic element in the original app JSX; Ancestor context is not an exact callsite; Unknown is intentionally not guessed. Component naming is limited to a statically named enclosing JSX function, not React's runtime ownership tree. The relative selector is structural and bounded, not globally unique. Browser zoom is unknown rather than inferred from DPR.

The dedicated serve transform uses the existing TypeScript AST and Vite's lockfile-resolved magic-string utility for insertion/source maps, and a static in-renderer registry. No third-party JSX instrumentation, React private internals, new dependencies, IPC, data export, notes, screenshots, persistence or game access. Only safe structural DOM fields, geometry, bounded computed style values, and build identity (version, full commit, dirty flag at launch) are retained in the panel. No user input values, text/HTML dumps, arbitrary attributes, URLs or CSS content are collected. Regions supply geometry only. Normal development and packaged runtime remain unmodified. Windows-only isolated launcher as in DI1.

Candidate validation: focused tests, real Vite transform, all 22 tracked renderer TSX files/601 intrinsic locations and synthetic native DI1/DI2 fixture passed. Actual application DI2 fixture passed (warm and fresh cache); owner accepted the revised dock design on 2026-12-09. No source-only release version change or DI3 work.

## Revised DI2 dock and precise selection
The Inspector now uses the app theme tokens, starts compact at the bottom-right, and expands when selection is activated. Collapse preserves active selection and Details; Expand restores the panel, Move cycles corners. A safe shell corner or compact mode may be used when the native game rectangle would obscure the dock. Select Element, Multi or Area explicitly; a click in Area selects an element, a drag selects a region. Parent/Child, previous/next sibling and the Children dropdown navigate the visible app-owned hierarchy; Up/Down/Left/Right are keyboard alternatives outside the panel. Passive children and display:contents wrappers are handled by bounded hit testing within the real hit target, and draggable app chrome is selectable while active. Highlights show tag and CSS-pixel size, numbered for multiple selections. No game DOM access or new runtime capabilities. Exact selection of complex overlapping/clipped shapes is not guaranteed; use hierarchy navigation. Revised native and real app fixtures passed; owner visual approval recorded on 2026-12-09. Full Windows packaged isolation retry passed, including RMT renewed consent and catalog restart; prior intermittent timeout was not reproduced and its cause remains unconfirmed.

Final local validation: Windows unpacked artifact full isolation and restart PASS (2026-12-09); 18 focused tests, 776 product tests with one expected platform skip, native and actual application fixtures, lint/types, SDK and short benchmark PASS. Owner visual approval recorded. No new release required.


### Cold-start verification

The dedicated serve config explicitly prebundles the nine renderer dependency entries together with automatic discovery disabled. The actual app fixture uses a unique empty optimizer cache on every run and asserts exactly one main-frame navigation; successful test artifacts are cleaned, failed ones retained. The middleware config test also uses its own cache and exercises the actual optimizer settings. The fixture console listener now uses Electron's event object. This addresses the observed late optimizer reload in PR #77 Windows CI; the original caught renderer exception was not established. Three independent local cold starts passed with the strengthened assertion; no production source, dependency, timeout, CSP or IPC changes.
