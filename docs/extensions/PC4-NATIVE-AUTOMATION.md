# PC4.4 native automation source gate

Status: v8 native-control pilot implemented; independently versioned Companion 0.2.6. PC4.3 accepted with follow-up #46. Owner requested explicit enable/disable from Companion. Real game compatibility and server acknowledgement remain unverified.

## Evidence
Historical client code and SESSION-VALIDATION-2026-11-20-STAGE3 identify five native checkboxes: capture until caught, continuous capture, revive, potion, return to hunt. Capture modes require VIP and are mutually exclusive in the native handler. The historical read-only sample matched 5/5 controls. The game changes checkbox state before sending its settings update, so a matching checkbox is not a server acknowledgement. The trainer's active-benefits UI renders a distinct VIP badge only for the game VIP (not battle pass VIP), with an expiry attribute for timed VIP. Current public terms text was not retrievable; no claim of current terms verification or server endorsement.

## v7 read pilot
Fixed native checkbox reader and strict five-boolean projection under renewed account/digest-bound read consent. Unavailable, hidden, ambiguous, malformed or contradictory state is not represented as current. v1-v7 packages remain compatible; v7 is strictly read-only.

## v8 explicit native control pilot
- Exact dashboard provider pokeidle.native-controls.v8; read grant alone cannot perform a write. Host-owned typed automationSet command accepts only a named key, desired boolean and opposite expected boolean for the selected account.
- One native confirmation per change, cancel default, describes possible in-game resource consumption and lack of server acknowledgement. No persistent write grant. Revalidate the selected account, view, generation, digest, read authority and hidden native view after the dialog. Reject older packages and fixture-only preview.
- One fixed synchronous native checkbox click only, no direct protocol writes, selector from IPC, retry, purchase or arbitrary code. Native game handles mutual exclusion. Before click require unique visible native controls, expected state, recognized connected economy status and no open modal. Positive visible native VIP badge required to enable either capture mode; missing/expired/ambiguous badge blocks activation. The game itself enforces entitlement. Rate limit one attempt per view per three seconds; pending operations serialize with reads.
- Display blocked/cancelled/dispatched/uncertain outcome explicitly. Dispatched means the native control was invoked, not confirmed on the server. Later reads are observations only; no optimistic application state, independent server acknowledgement, or automatic retry. If the source disappears during execution, outcome is uncertain. Existing inventory/RMT cadence unchanged.
- All writes in automated tests are synthetic fixture UI events; no agent changes to real accounts. Real markup, CSS visibility, actual native handler, entitlement freshness and server persistence are not yet verified. If the game hides the native controls or VIP marker in economy mode, the feature remains unavailable rather than bypassing them.

## Acceptance and next steps
Owner installs the matching new host and dist/pokeidle-companion-0.2.6.idleext, grants read consent, opens Automation, confirms one intended setting change, compares native game state and checks persistence on their own account. Do not claim confirmed server state until independently validated. No PC5 or merge until the owner approves and exact-head checks pass. No unsupported direct authenticated transport, no CDP bridge, no purchase, no background or unattended writes.
