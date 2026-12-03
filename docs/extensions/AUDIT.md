# EE6 audit: declarative extension engine

## Scope and release boundary

This audit covers the local declarative engine delivered in EE1-EE5: JSON manifest and inventory, bounded local envelope and persisted registry, experimental sandbox evidence, main-only synthetic read broker, and the actual native extension center. It does not certify arbitrary code or enable a game adapter, game mutations, storage permissions, or a marketplace. Only panel.render is exposed in production.

## Findings and changes

- Approval metadata accepted several invisible Unicode format characters (e.g. bidi marks and zero-width characters). Reject all Unicode Cf in manifest names/descriptions. Existing packages with such metadata become unavailable rather than silently reinterpreting the reviewed bytes.
- A full local package envelope was decoded again on every panel-list request. Cache the bounded immutable panel projection by validated LocalPackage object identity, not a user-supplied ID or digest alone. Updated and removed packages cannot reuse the old projection. Permission and live-origin eligibility are still checked on every result.
- The synthetic broker could become permanently full of 64 stale leases after a registry revision changed. Revalidate and retire stale leases before applying the cap, including pending-provider abort. Valid leases are still bounded.
- A native confirmation could outlive the initiating shell document during a reload/crash. Invalidate pending confirmations on top-level shell navigation, renderer failure and destruction, check the epoch and window health before displaying and after receiving native confirmation. No renderer-supplied file path or consent token.
- Registry checksum protects accidental corruption, not an attacker with local profile write access. Revocations are fail-closed in memory, and atomic writes are serialized; power loss between independent workspace/registry writes is not certified. A corrupt registry can block workspace replacement or clearing sessions if consent cannot be safely revoked. Recovery UX is still a follow-up.
- Performance improvement is structural (reuse a verified immutable projection, bounded lease reclamation), not a numerical CPU/RAM benchmark. Further load testing under large real workspaces and adversarial native browser behavior is required before beta.

## CI observation

The EE5 main push Linux real Electron smoke failed at `E2E timeout: extension removed`; the exact prior PR and local Windows checks passed. The working hypothesis is an E2E race with the asynchronous account reload and center refresh after clearing the session. EE6 adds explicit waits for native load/generation completion and the refreshed idle UI before removal, retaining the original assertions. Root cause is not independently reproduced on Linux locally; hosted validation is required.

## Future capability gates

Any real game adapter, dynamic panel, game mutation or storage capability requires a separately reviewed contract, explicit account authorization, revocation, bounded data, and appropriate lifecycle tests. No live transactions in engine tests. Arbitrary executable packages remain prohibited.
