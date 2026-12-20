# Performance benchmarks

[Português (Brasil)](performance.pt-BR.md) · [Public results (JSON)](performance-results.json)

IdleProject targets low host overhead while keeping each running game's own Chromium session active. These are **synthetic workload measurements, not minimum hardware requirements or a guarantee for real games**. All results below are from successful recorded experiments; no comparison with competing software is implied.

## Recorded results

### H4: developer desktop, 2026-12-02

- Hardware recorded for this experiment: AMD Ryzen 7 5800X, 8 cores / 16 logical processors, approximately 16 GiB RAM; Windows, Electron 45. Exact OS build, GPU model, driver and background load were not recorded at measurement time.
- One before/after run on the same machine; sequential 1/2/4/8 loopback HTTP game fixtures, hidden shell, 100 ms page timers, repeated identical stage reports and active-account dispatches.
- Four resource samples per session count, using the upper middle sorted value. Native operation counts are totals over the instrumented phase. The hidden 1.2-second timer test was retained.
- Optimization change: [0124f3e](https://github.com/melloxyz/IdleProject/commit/0124f3eca3908ee4ad3f71eb1158ad01855ee9f6). Parent: [e382e59](https://github.com/melloxyz/IdleProject/commit/e382e59d244e84f1af134b691056dd21ebeba04c). These identify the change, not independently recorded exact hashes of both historical executions. The measurements are maintainer-recorded; no historical CI run is claimed.

| Sessions | CPU before (%) | CPU after (%) | Working set before (MiB) | Working set after (MiB) | Native calls before / after |
|---:|---:|---:|---:|---:|---:|
| 1 | 0.490 | 0.209 | 898.59 | 869.10 | 420 / 1 |
| 2 | 0.494 | 0.249 | 1180.42 | 1130.59 | 844 / 2 |
| 4 | 0.760 | 0.231 | 1712.09 | 1657.26 | 1688 / 4 |
| 8 | 1.211 | 0.216 | 2793.70 | 2730.70 | 3376 / 8 |

At eight sessions, tracked native calls fell by 99.76%, CPU by 82.15% relative to the recorded baseline and summed working set by 63 MiB (2.26%). All sessions continued ticking, including 12 minimum hidden ticks. This is a single paired observation, not a statistically established general speedup.

### PC7: hosted Windows short benchmark, 2026-12-04

GitHub-hosted `windows-2025`, Windows Server 2025, Electron 45. Exact historical CPU model, logical processor count and available/total RAM were written to each original job summary, but were not available in the retrieved logs; consult the linked run summary. No guessed hardware specification is substituted. The second run recorded image `windows-2025-vs2026`, version `20261129.326.1`.

Same short loopback fixture and 1/2/4/8 session workload. The second run enforces the deterministic operation budgets and timer continuity. Each run starts with a temporary profile; no live accounts or game traffic.

| Sessions | Run A CPU (%) | Run A RAM (MiB) | Run B CPU (%) | Run B RAM (MiB) |
|---:|---:|---:|---:|---:|
| 1 | 0.510 | 429.92 | 0.371 | 429.68 |
| 2 | 0.571 | 522.30 | 0.568 | 521.83 |
| 4 | 0.591 | 704.62 | 0.312 | 703.37 |
| 8 | 0.573 | 1069.45 | 0.523 | 1077.80 |

- Run A: [PR #50 / Actions run 47413363884](https://github.com/melloxyz/IdleProject/actions/runs/47413363884), tested head `77475e04498133000f255d5f7248c35e8b69cbdf`.
- Run B: [PR #51 / Actions run 47423171861](https://github.com/melloxyz/IdleProject/actions/runs/47423171861), tested head `d5c3b05282ca55499b05b9e60a093d081f98d29b`.
- Both runs: zero tracked redundant visibility, attachment, mute and zoom calls, bounds calls equal to session count, at least 40 visible-phase ticks and 12 hidden ticks. Run-to-run fluctuations are not an optimization claim.

### PC7: four-session sustained benchmark, 2026-12-04

[PR #52 / Actions run 47427173822](https://github.com/melloxyz/IdleProject/actions/runs/47427173822), tested head `8de56a1903879f59c109cd58aeeb3d06a4b86046`. Windows Server 2025, runner image `windows-2025-vs2026` version `20261129.326.1`, Electron 45. Exact historical CPU/RAM details: original run summary; not recoverable from the retrieved log.

Four loopback accounts, 120 one-second samples with visible shell followed by 120 hidden, isolated storage markers, same native views, timer continuity and graceful stop. Verification startup bypasses the ordinary scheduler: visible metrics IPC is injected, hidden sampling and getState round trips are instrumentation. The phases are sequential, not randomized.

| Phase | Elapsed (s) | CPU median (%) | RAM first / last median (MiB) | Peak RAM (MiB) | IPC p95 (ms) | Timer delay p95 (ms) | Min ticks |
|---|---:|---:|---:|---:|---:|---:|---:|
| Visible | 120.52 | 1.659 | 725.55 / 524.56 | 729.31 | 3.816 | 3.687 | 1205 |
| Hidden | 120.24 | 1.412 | 511.34 / 274.94 | 516.39 | 0.717 | 2.010 | 1202 |

RAM medians use the first and last 12 samples per phase. No increase was observed in this four-minute run; sequential phases, working-set trimming, runner conditions and instrumentation prevent causal attribution or proof that leaks are absent.

## Reproduce and contribute

Use Node 24, Corepack and pnpm 10.34.0. Close unrelated heavy workloads, keep at least 5 GiB free for these local development tests, and never use a live profile. Use a disposable checkout for sustained verification; do not package or publish its alternate build.

```sh
corepack pnpm@10.34.0 install --frozen-lockfile
corepack pnpm@10.34.0 build
corepack pnpm@10.34.0 verify:performance performance-baseline.json
node scripts/performance-baseline-gate.mjs performance-baseline.json
```

Current sustained verification contract (report schema 3): before each timed phase the existing prime is followed by one or two separately reported one-second readiness observations, requiring complete process, RAM and account coverage. At most one new GPU or Utility auxiliary identity with otherwise stable process topology may have CPU unavailable on the first readiness observation; the same identity must be fully measured on the next tick. Any other incomplete observation, gap or failed recovery fails the test. No readiness observation enters the timed statistics or visible metrics IPC count. The benchmark still requires exactly 120 complete one-second timed samples per phase and four isolated running sessions. During a timed phase, at most one explicitly documented new GPU-process identity warming up may consume one additional scheduled tick (121 attempts maximum), only after a complete timed predecessor and with complete recovery on the immediately following tick; first timed sample remains strict. No incomplete CPU is counted as zero or included in the CPU median; valid RAM, IPC and timer delay of the timed transition are included in the corresponding summaries and reported separately. Readiness timing and RAM are reported separately. The test-only proof uses anonymous local ordinals, not process identities. Historical schema 1 and 2 results remain unchanged; the current gate requires schema 3.

For the sustained workload use the [dedicated workflow](https://github.com/melloxyz/IdleProject/actions/workflows/performance-sustained.yml); the [short workflow](https://github.com/melloxyz/IdleProject/actions/workflows/performance.yml) is also manually dispatchable by authorized maintainers. See the workflow for the exact alternative build commands and the [technical methodology](extensions/PC7-HOSTED-PERFORMANCE.md).

For a contribution record date, exact tested commit and dirty status, app/Electron/Node versions, OS and build, CPU/model/cores/threads, total and available RAM, GPU/driver (or unavailable), machine type, power/background-load conditions, scenario, active extensions, session count, window state, duration, sampling interval, raw measurements, result and reproducible commands. Repeat before/after runs under equivalent conditions; do not compare different machines as controlled experiments. Publish only sanitized synthetic measurements, never account names, cookies, profile paths, identifiers or credentials. Open a PR with the evidence; do not replace historical results.

## Metric definitions and limitations

CPU is the sum of Electron process CPU percentages; working set is the sum of process resident working sets, which can count shared pages more than once and may shrink through OS trimming. It is not private/unique memory. GPU-process CPU and RAM are process metrics, not hardware GPU utilization or VRAM. IPC p95 includes the injected evaluation overhead; main timer delay is not FPS or user-perceived latency. Fixtures deliberately exclude actual game rendering, network load and Companion polling, which vary by game. Real-game, long-duration, cross-platform and hardware GPU results are not yet established. No universal RAM/CPU ceiling or minimum system requirement is inferred.


Historical hosted runs used GitHub's synthetic PR merge ref, not the PR head alone: checkout log abbreviations A `91b8f82`, B `536454b`, sustained `a938589`. All three recorded image `windows-2025-vs2026` version `20261129.326.1` and Node `v24.22.3`. New benchmark runs print a whitelisted environment JSON to the log and attach it with the original measurement JSON as an Actions artifact (90-day retention, subject to repository policy). The versioned results JSON preserves selected historical evidence beyond log retention; the sustained historical entry contains the published summary, not all 240 raw samples.


### Additional recorded-hardware runs (PR #53, 2026-12-04)

Both successful benchmark jobs emitted exact environment metadata and uploaded their measurement artifacts. The **overall PR security check failed** on an independently disclosed build-tool dependency advisory; these benchmark results are not a release approval. Short run C: [47428744836](https://github.com/melloxyz/IdleProject/actions/runs/47428744836), AMD EPYC 9V45 host model, 2 virtual cores / 4 logical processors exposed, 16378.75 MiB total RAM, 13256.41 MiB available. At 1/2/4/8 sessions, CPU 0.334/0.303/0.429/0.384%, summed working set 430.31/524.23/705.77/1077.98 MiB. Sustained run B: [47428744978](https://github.com/melloxyz/IdleProject/actions/runs/47428744978), AMD EPYC 7763 host model, 2 virtual cores / 4 logical processors exposed, 16378.75 MiB total RAM, 13327.10 MiB available. Both ran Windows Server 2025 Datacenter build 26100, Microsoft Hyper-V Video driver 10.0.26100.1150, Electron 45.6.0, Node 24.22.3, clean merge checkout `36063082a899cb53ad29969031b323b14f3d8a6a`. Sustained visible/hidden CPU medians 1.966/1.738%, peaks 726.34/501.57 MiB, IPC p95 4.045/0.924 ms, minimum ticks 1205/1202. Different virtual CPU models: do not treat these as controlled paired runs. Full captured metadata and published measurements are in the JSON history; raw sustained samples remain in the run artifact.


### Paired renderer profiling (PR #57, 2026-12-04)

[Successful run 47444126561](https://github.com/melloxyz/IdleProject/actions/runs/47444126561), exact tested merge checkout `6f0c28a8d04aba2de364c7d608d30def41e91a6c`. Intel Xeon Platinum 8573C, 2 virtual cores / 4 logical processors, 16378.75 MiB RAM (13430.84 MiB available), Windows Server 2025 build 26100, Hyper-V Video, Electron 45.6.0, Node 24.22.3. Two disposable builds on the same runner: pre-optimization Sidebar/StatusBar from `67e7b7e` and current components; identical remaining source and dependencies. Four isolated loopback accounts; 40 unchanged-label and 40 alternating-label IPC samples per variant. In each phase, the baseline invoked account rows 160 times and the status bar 40 times; optimized parent invocations were zero. With unchanged labels the optimized metric components also had zero invocations; with changing labels they had 160 account and 40 aggregate label invocations. All samples received and timers advanced. These are actual component function invocations in a synthetic accelerated workload, not React commit counts, CPU/RAM savings or real-game measurements. Raw counts and runner metadata are in the run artifact and structured summary in the JSON history.


### Sustained Companion workload (PR #58, 2026-12-04)

[Successful run 47445273986](https://github.com/melloxyz/IdleProject/actions/runs/47445273986), tested merge checkout `db33989e55461134f64543095cc4cf39e26eed69`. Intel Xeon Platinum 8573C, 2 virtual cores / 4 logical processors, 16378.75 MiB RAM (13394.34 MiB available), Windows Server 2025 build 26100, Hyper-V Video, Electron 45.6.0, Node 24.22.3. Four intercepted synthetic game sessions, one selected Companion using actual consent, read and cache paths; 125 one-second samples per sequential phase.

| Phase | CPU median | Working set peak (MiB) | Reads | Inventory opens | RMT opens | Read p95 (ms) | IPC p95 (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Closed | 0.253% | 771.44 | 0 | 0 | 0 | N/A | 2.556 |
| 5s | 0.270% | 466.19 | 25 | 8 | 3 | 253.545 | 2.582 |
| 1s | 0.657% | 250.39 | 122 | 8 | 2 | 3.080 | 2.770 |

All phases recorded at least 1257 timer ticks per account; session identity, independent scan cadence, modal restoration and closed-panel revocation passed. Read latency includes different proportions of inventory/RMT reads, so the p95 values are not directly comparable. Fixed phase order and warmed processes confound memory comparisons; falling working set does not establish savings caused by the Companion or absence of leaks. Metrics are whole-app summed process working sets, not unique private memory; verification instrumentation contributes overhead. No real game network traffic or economic actions. Raw evidence and hardware metadata are retained in the run artifact; the JSON history contains the measured summaries.
