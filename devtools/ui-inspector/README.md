# Developer UI Inspector

A development-only visual review tool for IdleProject's own application UI. The public application does not include the Inspector, its source markers, or its annotation tools.

## Quick start

- Ordinary development: `corepack pnpm@10.34.0 dev` (Inspector absent).
- Isolated Inspector session on Windows: `node scripts/dev-inspect.mjs`.
- Activate selection with **Select** or **Ctrl+Shift+U**. The dock starts compact at the bottom right. Move cycles safe corners; Expand and Collapse preserve selections and notes.
- Select an application element or draw an Area. Auto note opens the annotation editor on a completed single selection by default; turn it off for inspection only. Multi allows explicit grouping (up to eight targets per note).
- Use Parent, Child, sibling controls or the Children picker for precise visible elements. Enter selects the focused element; arrows navigate outside the tool. Escape cancels editing or selection; Clear removes selections without deleting notes.
- Details shows the captured source, geometry and permitted computed styles. Refresh captures a new snapshot. Direct JSX is the original intrinsic callsite; ancestor context is approximate, unknown is not guessed.

The launcher requires Windows, no additional arguments, a dedicated development configuration and a new temporary portable profile. It never copies the normal profile. Other operating systems fail closed. The server binds loopback (port 5188 or a free alternative); HMR is disabled, so restart for code changes. Temporary visual profiles are deliberately retained because they may contain developer-created data. Use synthetic data, not real accounts, in acceptance testing.

## Notes and export

Notes remain in memory until explicitly exported. Enter a title and change description, Save note, edit/delete/undo, or clear/new session with confirmation. Live pins follow only the original eligible DOM instance; removed or reordered targets become historical. Region pins become historical after relevant scroll/resize or selection exit. Imported snapshots are historical, never automatically attached to a selector.

Review export offers compact Markdown (default), detailed Markdown and full JSON. Compact Markdown retains source/provenance, relative selector, visible bounds, build identity, theme and viewport without the full computed-style dump. Use Copy reviewed or Save reviewed file after reviewing the exact payload. If clipboard access is denied, the preview is selected for manual Ctrl+C. Open session validates a user-chosen JSON and requires confirmation before replacing existing notes. Save JSON before quitting; no automatic session persistence or guaranteed recovery.

Limits: 32 notes, 8 targets per note, 120 title characters, 2000 note characters, 8192 UTF-8 bytes per target, 512 KiB per JSON session, 20 undo operations. User-entered notes may contain private information. Advisory pattern warnings do not guarantee secret detection; redact or remove private notes before sharing.

## Isolation and privacy

The Inspector is enabled only in the dedicated development serve configuration with explicit opt-in and a fresh profile. Ordinary dev, preview and distributable builds do not include Inspector code even when the opt-in flag is present. No added IPC bridge, game DOM access, remote debugging, screenshots, clipboard reads, telemetry or automatic submission. Automatic metadata is restricted to approved structural fields, source descriptors, geometry, styles and build context; raw text/HTML, arbitrary attributes, input values, cookies and storage are excluded. Only explicit user-reviewed copy/download and chosen-file import are supported.

Native WebContentsView surfaces and foreign frame elements are excluded. Ambiguous Stage or native header geometry blocks selection. The shell portal exception is for directly hit app-owned controls, not a screenshot/capture permission. Native view bounds, ordering and input handling are not changed. The Inspector does not certify general application security or prevent a developer from typing a secret in a note.

## Validation and troubleshooting

- Focused tests: `node --test --test-concurrency=1 devtools/ui-inspector/*.test.mjs`.
- Native fixture (Windows CI): `node devtools/ui-inspector/verify-native.mjs`.
- Actual app, ordinary dev and preview fixtures (Windows): `node devtools/ui-inspector/verify-app.mjs`.
- Ordinary-only runtime fixture: `node devtools/ui-inspector/verify-ordinary.mjs`.
- Standard lint, typechecks, application tests, SDK, Windows isolation and performance baseline remain required.

The test fixtures use disposable synthetic profiles, explicit temporary output/cache directories and bounded waits. Ordinary dev/preview use the standard renderer config with test-only main-process observation and isolated cache/server settings. Dedicated startup uses a fresh optimizer cache and requires one main-frame navigation. Native tests count signal-bound subscriptions, observers, and RAF work across repeated cycles; this is not a claim of zero CPU or all browser listeners. Failed actual-app fixture artifacts are preserved for diagnosis. File tests use fixture-managed save destinations; clipboard adapter and denied fallback are verified without reading the real clipboard. OS file picker and real clipboard require manual acceptance.

If selection is unavailable, inspect only the application shell, verify Stage/header markers and move the dock. The tool may move or compact to avoid native views. Complex clipping, stacking, pseudo-elements, canvas and physical DPI are not guaranteed; browser zoom is reported unknown. Relative selectors are not globally unique, enclosing JSX name is not React runtime ownership, and a reused DOM node may represent different semantic content. Source and build identity describe capture-time snapshots, not the current repository. Inspector labels are English; metadata accepts the four supported app locales.

No screenshots, persistent history service, automatic AI submission or cross-platform isolated launcher are included.
