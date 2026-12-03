# Games Hub quality checkpoint (GH6)

Scope: v0.4.0, no production feature or catalog inventory change. Reviewed baseline d787d70bf2f2de9fd07834449f4ca5ac36936005. Local verification on Windows, 2026-12-03.

| Area | Evidence |
|---|---|
| Catalog publication | 460 tests in 42 suites, including actual catalog/assets and revision guard; new publication lifecycle using the real engine/disk/images/transport with mocked HTTPS responses, new games with/without artwork, cache restart and higher-revision rollback |
| Live catalog | Fixed raw GitHub main URL returns revision 4 / four entries; every public artwork SHA-256 matches; total image payload 166,308 bytes |
| Normal app refresh | Fresh isolated portable profile, no seeded cache; actual remote catalog fetch wrote a validated revision 4 cache with ETag |
| UI | Real Electron smoke covers startup, search, filters, detail images, four locales, themes, modal cancellation, explicit internal launch and existing/duplicate/archived accounts, background execution, popout and Escape. Windows UI Automation found all four games and both community actions after resize to near the minimum supported window size (1040 x 708 measured outer bounds); this is not pixel-level layout or accessibility certification |
| Security and persistence | Trusted IPC rejection, native session isolation, cookie/localStorage persistence across two full processes, canonical home and referral-once, failure injection, recovery and graceful shutdown |
| Community | Both YAML forms exist on the GitHub default branch; href/explicit navigation and copy fallback presence checked in renderer. No public issue submitted or real external browser form interaction asserted |
| Engineering | Lint, node/web typecheck, production build, dependency audit (no known vulnerabilities at check), private-file guard, diff check |
| Performance | Synthetic idle page, 1/2/4/8 isolated accounts; all timers remained active even with the shell hidden |

Performance sample (sum of Electron process working sets; shared resident pages may be counted more than once, not unique/private RAM; median of four short measurements):

| Accounts | Working set (MiB) | Minimum ticks visible | Minimum ticks hidden |
|---:|---:|---:|---:|
| 1 | 806 | 40 | 13 |
| 2 | 1073 | 41 | 12 |
| 4 | 2373 | 40 | 12 |
| 8 | 3485 | 40 | 12 |

No hardware-independent RAM/CPU or FPS guarantee. Real games may consume significantly different resources. Separate Chromium partitions and background timer continuity have a memory cost; do not reduce isolation to optimize it. Catalog limits remain 256 entries, 1 MiB JSON, 1 MiB per static raster, 16 image cache slots, four concurrent image loads, no background catalog polling. The runtime may retain decoded images for rendered cards; the disk-cache cap is not a total RAM cap. Previous Linux artwork smoke intermittency passed the v0.4.0 packaged Linux job; root cause was not conclusively established.

The new lifecycle simulation does not change main or publish fictitious entries; no real game sign-ups or referral rewards tested. Native signing/automatic install constraints remain. See [GUIA-PT-BR.md](GUIA-PT-BR.md) for operational instructions.

Windows unpacked executable: full source-equivalent UI, security, isolation and two-process restart smoke passed. The build is unsigned and was not published by the local test.
