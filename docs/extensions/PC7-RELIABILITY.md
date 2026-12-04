# PC7 reliability checks

This checkpoint extends the synthetic Electron verification suite to hold an explicit native setting confirmation open, close the Companion panel, then complete the stale confirmation. The expected result is blocked with no setting change or native change event. Consent regression also covers reopening the same account/view/generation with a new revision and rejecting stale grant completion. No new game operation or permissions; fixtures are synthetic only.

Baseline main 24df82b: release 0.4.15 published with 18 assets, release workflow 47395006743 succeeded, public update feed verified for five distributions. PC5 exact-head Windows and Ubuntu CI, CodeQL, audit green. PC6 remains deferred (#48). PC7 quantitative benchmark pending sufficient available memory and representative Companion polling fixture. The future Performance Center is a separate mandatory pre-beta milestone.

Local heavy validation deferred to avoid interrupting running sessions; hosted exact-head CI must pass. Runtime verification code is bundled and the existing release gate treats its change as distributable, so proposed host version 0.4.16; Companion remains 0.3.0. No version/tag on main until reviewed merge. No live account access.
