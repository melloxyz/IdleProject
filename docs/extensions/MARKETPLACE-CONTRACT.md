# Community Marketplace catalog contract (CM1)

This is the pure, versioned catalog contract, not an active marketplace, a trust root or an installer. No network, IPC, account data, package execution or permission grants occur here. The fixed intended repository is `melloxyz/IdleProject-Marketplace`; its creation and publication are later milestones.

## Wire format

Strict UTF-8 JSON without BOM, duplicate keys, unknown fields or ambiguous object keys. The root fields are `schemaVersion: 1`, `revision` (positive safe integer), `issuedAt` and `expiresAt` (integer Unix seconds), `entries` and `revocations`. The validity interval is positive and no longer than seven days. Empty catalogs are valid.

Each entry has exactly:
- `publisher`: `namespace`, `githubId` (positive numeric GitHub user ID), `githubLogin` (canonical lowercase login).
- `category`: analytics, dashboards, utilities, or game-specific.
- `releases`: one or more immutable release descriptors, all for the same extension ID.

Each release has exactly `manifest` (complete existing extension schema v1), `sha256` (lowercase hex digest of the complete .idleext bytes), `size` (exact byte length), `sourceCommit` (40 lowercase hex digits identifying the reviewed source in the marketplace repository), `releaseId` and `assetId` (positive numeric GitHub IDs). The tag is derived as `ext-<id>-v<version>`; the asset name as `<id>-<version>.idleext`. No arbitrary URLs are accepted. The existing manifest validator is authoritative for localized text, version, engine range, scope, permissions and resource inventory. CM4 must independently inspect the actual bytes and compare manifest and digest before confirmation/install.

The namespace equals the first segment of the manifest ID. Within one snapshot a namespace, numeric publisher ID and canonical login must remain consistent. The idleproject namespace is reserved to the maintainer GitHub account ID 93786073; this is a constraint, not an authentication proof. Package IDs, version identities, digests, release IDs and asset IDs must not be duplicated. Ordinary packages can request only panel.render; the existing exact built-in dashboard manifest is the only sensitive-provider exception, restricted to the reserved namespace. Dashboard payload validation remains mandatory in the existing package validator. No new capabilities or arbitrary code are introduced.

Revocations have exactly `id`, `version`, `sha256`, and `reason` (security, policy, withdrawn). They may refer to packages no longer listed. Conflicting identities or duplicate digest/version records are rejected. A revoked digest cannot be selected even if listed. CM2/CM4 must preserve authenticated revocations independently of catalog refresh and block known revoked bytes in local import as well.

## Bounds and selection

| Limit | Value |
| --- | --- |
| Catalog bytes | 2 MiB |
| Entries | 500 |
| Releases per entry | 20 |
| Revocations | 1,000 |
| Package envelope | 1,500,000 bytes |
| JSON nesting | 32 |
| Catalog structural/string tokens | 250,000 |
| Validity | 7 days maximum |
| Future clock tolerance | 300 seconds |

The existing manifest/resource JSON token limit of 40,000 remains unchanged. Limits apply together: not every combination of maximum entries/releases fits in 2 MiB. A catalog never grants a capability. Select the highest compatible non-revoked stable release; an installed version is an exclusive lower bound. Preview releases may be described, but automatic candidate selection excludes them. The caller supplies known revoked digests from trusted state.

After authenticating the exact raw bytes, evaluate freshness and revision using the trusted clock and persisted highest verified revision/digest. Reject lower revisions, a different digest at the same revision, excessive future skew and expiry. Equal revision with identical digest is acceptable while fresh. The pure checks are not cryptographic verification. CM2 must handle durable anti-rollback state, publisher/version continuity across revisions, key rotation, revocation persistence, clock rollback and atomic recovery; do not trust a checksum alone. No initial trust anchor or signed production catalog exists at CM1.

CM2 owns signature verification and transport; CM3 owns browsing UI; CM4 owns byte verification, consent, installation and revocation enforcement; CM5 owns curated publication and attestation. No production catalog has been published.
