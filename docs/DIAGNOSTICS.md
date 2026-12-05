# Local diagnostics and recovery (F1)

IdleProject is local-first. Diagnostics are recorded only by trusted application code; game pages and extensions cannot submit arbitrary diagnostic text. There is no telemetry, remote upload or backend. Support UI, reviewed export and GitHub submission are separate milestones.

## Contract
`src/shared/diagnosticCodes.ts` is the stable allowlisted registry of event IDs, severity and recovery classification. Keep IDs immutable and add new IDs rather than repurposing existing ones. Existing event names and bounded numeric codes are retained. New JSONL entries have only `at` (UTC timestamp), `event`, `diagnosticId`, `severity` and optional bounded integer `code`. Older entries remain valid historical records without the two added fields. Never include raw error messages, stacks, account IDs, filenames, URLs, game content, tokens, cookies or network data.

Families: CORE (startup, shell, fatal, general operation), GAME (navigation, crash/recovery), DATA (workspace/session operations), SEC (IPC rejection), PERF (metrics), UPD (check/download/apply), HUB (game catalog), EXT (registry/operation), MKT (expiry, trust, install, unavailable, clock, storage). Info events describe lifecycle/recovery; warnings/errors/fatal reflect impact, not a claim of root cause.

## Boundaries
- Existing H3 JSONL logger retains two 1 MiB files and a 128-entry write queue; rate-limit noisy error classes per event for 30 seconds using a monotonic clock in main. Recovery/lifecycle events are not throttled by this gate.
- Game/shell recovery budget remains three retries with 1/2/4 second backoff. No new automatic destructive recovery, storage wipe or update execution.
- Update retry stages, extension result status, and Marketplace trust states are converted only from typed internal results. Cancellation and verified offline-fresh cache are not failures. Marketplace status observation does not change the trust state machine or signature/expiry policy.
- Main native recovery errors are localized in all four dictionaries; existing safe recovery controls and confirm dialogs remain intact. Status/tooltip codes and settings error IDs map to the same registry. Before workspace startup the fallback locale is the default; the early portable-directory initialization message is unchanged.
- Existing Companion-specific operation/state handling remains inside its subsystem; no game data is logged. A broader report/export pipeline is explicitly out of F1 scope.

## Verification
Use the shared Vitest suite (diagnostic codes, log rotation, resilience, i18n, IPC, update and Marketplace regression), both TypeScript checks and lint. Real renderer/native behavior must be validated with a synthetic isolated profile; never read live profiles for diagnostics.
