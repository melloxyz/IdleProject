# Help and support

Open Help & Support beside Settings, or use Report a problem on a warning or error. The help page explains safe recovery and opens the local diagnostics directory only on request. The existing shell reload and diagnostics fallback remains available.

## Prepare and review a local report

Choose a bug, suggestion or other feedback. Enter a title (120 characters) and description (2000 characters); bugs also allow optional expected behavior and steps (2000 characters each). Do not enter passwords, tokens, account details or other private information.

Optional context is off by default. You can include app version, OS and architecture; a contextual diagnostic ID and observation time (when the report was opened); recent diagnostic events; and verified public extension IDs and versions. Only explicitly selected data is collected. The diagnostic history includes at most 50 known events from the last 24 hours, read from two bounded local log files. Unsafe, inaccessible or malformed records may be omitted. The extension section excludes local unverified packages and identities no longer allowed by the existing marketplace trust policy. No account mappings, permissions, URLs, game content, raw logs or machine identifiers are exported.

Choose plain text or JSON, then review the exact content. The application masks recognizable sensitive patterns in user-entered text on a best-effort basis, counts substitutions, and never guarantees anonymity. Masking covers recognizable credential assignments and headers (including common quoted keys and cookie headers), IP address literals and common absolute paths. Invisible control characters are removed before matching. Unquoted paths and cookie headers may conservatively mask nearby text up to a delimiter or line end. Unlabeled identifiers, unusual encodings, malformed syntax and ambiguous free text can still contain sensitive information. Review manually and edit the draft to remove remaining private information. The exported field labels are stable English labels.

Confirm review explicitly before copying or saving. Copy writes to the operating system clipboard; save uses a native file picker and creates a new file only, outside the app profile. Existing files are never overwritten. A failed filesystem write may leave an incomplete new file at the chosen location. Each review allows a single export attempt; review again for a second copy or save, after cancellation, or if the review expires (15 minutes). Editing or discarding invalidates the review. Closing the dialog discards the in-memory draft but does not delete files or clipboard content already exported. Local reports remain the default. No automatic submission, upload, persistent report history, screenshot capture or image attachment is provided.

## Optional public GitHub issue

Select Public GitHub issue instead of Local report. Review the exact sanitized Markdown and the official destination. Optional diagnostic data remains off unless explicitly selected. Public issues can be read by anyone; do not post vulnerabilities, credentials, private account information or other sensitive content. Automatic redaction is not anonymity.

Check the public acknowledgment and choose Copy report and open GitHub. IdleProject copies only the reviewed bytes and requests the OS default browser to open the fixed category form. No report content is included in the URL. Sign in to GitHub, enter a safe title, paste the report into the form, review it again and submit it yourself. The app does not create an issue, store GitHub credentials, upload attachments, track submissions or verify that the page loaded. OS clipboard services may synchronize copied content.

If copying fails, the browser is not opened. If the browser cannot open after a successful copy, explicitly acknowledge and retry opening; this does not copy or recollect data. The review and retry expire after 15 minutes or are invalidated when you change or discard the draft. If a form is unavailable, use the displayed official issue chooser manually. The local report route remains available without GitHub or an internet connection. Do not post confidential security reports in public issues; use the separate security route below.

## Report a security vulnerability privately

Choose Report a security vulnerability on the Help and Support home page, read the instructions and explicitly choose Open security page. The app only requests the default browser to open the fixed [official Security page](https://github.com/melloxyz/IdleProject/security). No diagnostics or report contents are collected, copied or submitted by this action. If opening fails, use the displayed address manually or retry.

Sign in to GitHub, read the [security policy](../SECURITY.md) and use Report a vulnerability under Advisories. If private reporting is unavailable, do not post details publicly. Follow the policy to request a confidential contact without disclosing sensitive information. Normal bugs and suggestions still use the existing public and local report flows.

## What happens after submission

New bug reports, feature requests and general feedback receive an initial triage label and a category. Search [existing issues](https://github.com/melloxyz/IdleProject/issues) first. The maintainer may ask for minimal additional sanitized information or link a duplicate to a canonical issue. No technical logs, screenshots or account details are required. See [maintainer triage](TRIAGE.md) for status, priority and release handling. An accepted report is not a promise of a release date. A release-bound fix is not considered delivered until its public version is verified.

## Boundaries and verification

The trusted shell uses dedicated, schema-validated preparation, invalidation and export IPC. The main process collects selected context, constructs the bounded versioned report (64 KiB maximum), retains one reviewed serialized snapshot in memory and exports only those bytes. No arbitrary path or report content is accepted by the export IPC. Existing filesystem checks are best effort against local race conditions, not a guarantee against hostile local processes. Reports remain local until the user chooses to share the exported content. No new dependency or application network request carrying report content is required. Explicit public handoff requests the OS browser to open only the fixed official GitHub form.

The modal uses the existing overlay protocol: native game views are hidden, not destroyed. Four locales are supported. Unit tests cover selection, bounds, projections, sanitization, invalidation and file export. The isolated Electron verification fixture checks the actual UI, exact saved bytes and clipboard adapter bytes (without modifying the real OS clipboard), cancelled export, native session retention and foreign sender rejection. Verify native test outcomes separately from unit and type checks. F4 adds a public handoff state machine, separate explicit acknowledgment, fixed form routing and partial-success recovery. Its native verification uses simulated clipboard/browser adapters, never real account login or issue submission. F5 adds a separate fixed Security page action and documented triage; F6 remains the full support-flow acceptance gate.
