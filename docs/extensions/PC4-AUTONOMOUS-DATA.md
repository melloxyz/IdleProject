# PC4 rework: autonomous Companion data

Status: owner rejected PC4 twice; do not merge or advance. The DOM-based inventory/market preview is not the intended production experience.

## Acceptance
- With an already authenticated game account and explicit scoped read consent, the full-screen Companion receives item and ball quantities automatically; no user navigation through the game, backpack, or market.
- Resolve item labels and sprites against a validated catalog of public assets, preserving identity and quantity. Unknown IDs are not silently dropped. Distinguish absent from empty. No fabricated values or generic image presented as the item's actual sprite.
- Read current gold offers, market catalog and recent price observations with correct unit/total semantics, pagination coverage, request correlation and freshness. Do not represent a partial page as the entire market.
- Keep the 1s/5s display cadence independent from market request cadence. No unnecessary extra login, parallel sockets, unbounded polling, or four-account cross-contamination. Test reconnect, revoke, stop, restart, no initial snapshot, gaps, stale data, limits, and unknown catalog entries.
- Native VIP settings eventually configurable from the panel with separate explicit write permission, entitlement checks, permitted official actions, acknowledged readback, no optimistic false success. Include capture, return to hunt, potion/revive and other validated available controls. Extension rule automation is distinct from native VIP and requires independent limits and confirmation. Do not bypass VIP restrictions.
- Owner validation must reproduce populated inventory and market without opening game menus; no advance to PC5 merely because synthetic tests are green.

## Current source-neutral groundwork
AccountOverviewState is a bounded internal projection of already authorized, normalized input. It accepts only known inventory and boolean settings fields, positive safe integer IDs, nonnegative safe integer quantities, a trusted account/generation and local monotonically sequenced events. Complete map replacement on supplied fields; absent fields preserved for deltas, missing is null, known empty is []. Gaps or malformed events clear state; a new full snapshot may recover. Source owner must discard the instance on revoke/disconnect or account-generation change. Sequence is an internal source contract, not a claim of a server sequence. No transport, IPC, live provider, catalog or writes are implemented by this module.

## Source gate
Prefer a supported read-only integration with the existing authenticated session. Verify the provider's documentation and the relevant permissions. A bounded official UI-mediated adapter could be evaluated as a fallback, with automated non-mutating navigation only if its impact on farming, economy mode and response freshness is proven; it cannot be labeled complete without evidence. Do not silently grant production debugger capabilities, raw traffic bridges, hooks, arbitrary execution, or parallel authentication. Existing project security constraints remain. Market and VIP writes require their own scoped contracts. This source gate is unresolved.

The autonomous inventory pilot is described in [PC4-AUTOMATIC-INVENTORY.md](PC4-AUTOMATIC-INVENTORY.md). It is a bounded UI-mediated source, not full-state ingestion. The autonomous market and supported full-state source gates remain unresolved. PC4 stays draft; any test build is a pilot, not approval of the milestone.
