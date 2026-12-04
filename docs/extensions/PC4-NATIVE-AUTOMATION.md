# PC4.4 native automation source gate

Status: initial offline contract implemented; production adapter and writes not enabled. PC4.3 is owner-approved with non-blocking follow-up #46.

## Evidence
Historical public client and research report SESSION-VALIDATION-2026-11-20-STAGE3 confirm five native checkboxes: capture until caught, continuous capture, revive, potion, return to hunt. Only the two capture modes require VIP in the inspected client, and those modes are mutually exclusive. The historical read-only parity sample matched 5/5 controls; it did not prove server acceptance of any mutation. The native onchange handler updates the visual checkbox before sending a settings update. A matching DOM checkbox alone therefore cannot confirm acknowledgement, and unchecked capture controls do not prove entitlement. The current public terms page could be located but its text was not retrievable in this session.

## Implemented
A fixed, source-gated native checkbox reader and strict projection of the five booleans, plus a pure single-change intent planner. Missing, hidden, duplicate, malformed and contradictory state is unavailable. The planner requires a separate trusted write grant, explicit desired state, and independently established VIP entitlement for enabling capture. It is not itself an authorization mechanism and does not send any game operation. No new IPC, permissions, package version or production wiring.

## Gates before production activation
- Verify the current native read surface in economy mode and during disconnect/reconnect, without changing any settings. Do not treat hidden controls, default state, or stale values as current.
- Verify a current trustworthy entitlement source and acknowledgement/readback signal. If an action cannot be confirmed independently, do not claim success or automatically retry.
- Introduce dedicated digest/account/generation-bound write consent and a narrow host-owned operation contract; deny on revoke, navigation, account switch, stale data or ambiguity.
- Native game controls only; no direct protocol writes, CDP bridge, arbitrary scripts, purchases or bypass. No real setting changes by agent without explicit test authorization.
- Synthetic tests and real owner validation before production approval. No PC5 or merge while this gate is unresolved.
