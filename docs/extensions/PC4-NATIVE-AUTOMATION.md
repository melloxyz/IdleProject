# PC4.4 native automation source gate

Status: v7 read-only native settings pilot implemented, with independently versioned Companion 0.2.5. PC4.3 is owner-approved with non-blocking follow-up #46. Production game writes are not enabled.

## Evidence
Historical public client and research report SESSION-VALIDATION-2026-11-20-STAGE3 confirm five native checkboxes: capture until caught, continuous capture, revive, potion, return to hunt. Only the two capture modes require VIP in the inspected client, and those modes are mutually exclusive. The historical read-only parity sample matched 5/5 controls; it did not prove server acceptance of any mutation. The native onchange handler updates the visual checkbox before sending a settings update. A matching DOM checkbox alone cannot confirm acknowledgement, and unchecked capture controls do not prove entitlement. Current game markup and write semantics still require validation.

## Implemented
Fixed native checkbox reader, strict five-boolean projection and pure single-change intent planner. New exact SDK dashboard v7 / pokeidle.automation.v7 adds the Automation tab with localized, read-only status for each setting. Missing, hidden, duplicate, malformed and contradictory state is unavailable; unavailable or stale HUD/Hunt state suppresses settings. No invented entitlement; the two capture modes are marked VIP based on historical UI. The host uses the existing fixed isolated-world broker, account/view generation, digest-bound renewed read consent, cadence, expiry, and revocation. No new game query, click, direct protocol, script supplied by a package, permission or write IPC. Inventory and market cadence, layout and package v1-v6 remain supported. The planner is not an authorization mechanism and cannot send game operations.

Unit regression tests and synthetic Electron integration verify exact v7 package, renewed read consent, unavailable values before consent, displayed native booleans, fixture-side state change refresh, hidden controls unavailable, no game settings change events and closed lease. The owner must confirm that the real economy-mode UI exposes these controls; visually hidden checkbox implementations or changes to the game's markup may make the values unavailable.

## Gates before enabling writes
- Verify the current native read surface in economy mode and during disconnect/reconnect, without changing settings. Never treat default state or stale values as current.
- Verify a current trustworthy entitlement source and acknowledgement/readback signal. If an action cannot be confirmed independently, do not claim success or automatically retry.
- Introduce dedicated digest/account/generation-bound write consent and a narrow host-owned operation contract; deny on revoke, navigation, account switch, stale data or ambiguity.
- Native game controls only; no direct protocol writes, CDP bridge, arbitrary scripts, purchases or bypass. No real setting changes by agent without explicit test authorization.
- Synthetic tests and real owner validation before production approval. No PC5 or merge while this gate is unresolved.

## Local pilot
Host 0.4.14 and Companion 0.2.5. Use the new Windows host and install dist/pokeidle-companion-0.2.5.idleext through Settings > Extensions; grant the updated read-only scope and compare the Automation tab to the native game settings. This does not enable or disable any native automation.
