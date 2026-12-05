# Community Marketplace trust and cache (CM2)

The main-process service authenticates metadata and preserves trust history. It does not install extensions, expose IPC, grant permissions, start a timer or enable a marketplace in the application. CM3 will wire read-only browsing and a six-hour refresh schedule to a single service instance. CM4 must enforce the accepted catalog and ledger at all sensitive package/consent boundaries. CM5 provisions a reviewed trust anchor and creates the publication repository. CM5 provisions the production factory with the reviewed pinned root; isolation verification still uses the explicit null-root service.

## Signed bundle and roles

The only intended network source is `https://raw.githubusercontent.com/melloxyz/IdleProject-Marketplace/main/catalog/signed-v1.json`. One fixed HTTPS request, no credentials, referrer or redirects, ten-second deadline, bounded streaming response, no arbitrary URL or network-provided key. Metadata uses one bundle to avoid mixing catalog and delegation responses. The strict UTF-8 JSON envelope has exactly:

- `schemaVersion: 1`
- `delegation`: canonical padded base64 of the original delegation JSON bytes
- `delegationSignature`: canonical base64 of the 64-byte Ed25519 signature
- `catalog`: canonical padded base64 of the original CM1 catalog JSON bytes
- `catalogSignature`: canonical base64 of the 64-byte Ed25519 signature

Sign the concatenation of the UTF-8 domain separator `IdleProject-Marketplace/v1/delegation` or `IdleProject-Marketplace/v1/catalog`, a single NUL byte, and the exact original document bytes. No JSON reserialization is used for signatures. The delegation must be signed by the offline application-pinned Ed25519 public root. The catalog must be signed by the distinct Ed25519 publication key authorized by that delegation. Public keys are canonical 44-byte SPKI DER; signatures are verified using Node crypto. No private keys are stored in source, cache or the application. Synthetic tests generate ephemeral key pairs.

Delegation JSON has exactly `schemaVersion: 1`, positive integer `epoch`, `issuedAt`, `expiresAt`, `firstRevision`, `lastRevision`, and `publicKey` (canonical base64 SPKI DER). At most 90 days of validity and 10,000 revisions per delegation, with the catalog's own seven-day maximum validity and five-minute future skew. Catalog validity and revision must be wholly within the delegation. The cache records the greatest authenticated revision and delegation epoch. A repeated epoch must have identical delegation bytes; a new root-signed epoch must start strictly after the previous authorized revision range. A compromised publication key therefore cannot reserve all future revisions. Epochs may be skipped when an offline client reconnects because each delegation is independently root-signed; range overlap, rollback, equivocation and expired metadata are rejected.

Publication key rotation does not change the root. Replacing a compromised root requires a separately reviewed application update and cache migration/recovery design. This design borrows role separation, expiry and rollback resistance from TUF; it is not TUF compliant and does not implement threshold signatures. Production key custody, independent review of signing/rotation and recovery procedures are CM5 release blockers. A first-time client cannot know about a newer withheld signed snapshot; an offline client cannot learn new revocations. Expiry bounds this exposure, not immediate revocation.

## Persistence, continuity and offline

Two fixed 8 MiB state slots and a small atomic pointer; even a full temporary replacement is below 32 MiB. Each record holds exact signed wire bytes, acceptance time and cumulative identity/revocation ledger. Inactive slot is written and fsynced before pointer replacement. On restart, verify the active checksum, signature chain at the original acceptance time, ledger schema and consistency with the authenticated head. An interrupted replacement before pointer commit leaves the previously committed state authoritative. An absent pointer with orphaned data, invalid active state or failed write blocks trust; never silently roll back to an earlier slot or reset history. Explicit recovery from corruption requires a reviewed procedure, not automatic deletion. Checksums detect accidental damage, not an attacker with write access to the local OS profile; fully malicious local rollback/deletion and untrusted system time are outside this model.

Record publisher namespace to stable numeric GitHub ID (login may legitimately change), immutable version/digest/descriptor and GitHub release/asset IDs, and the union of authenticated revocations. Disappearance from a later catalog does not forget identities or revocations. Reject conflicting reuse across revisions. History bounds: 2,000 publishers, 10,000 release descriptors, 10,000 revocations and the slot byte limit; capacity exhaustion fails closed instead of evicting evidence. Descriptor identity is conservatively bound to the parsed release serialization. Catalog wire bytes remain limited to 2 MiB before base64 wrapping; the envelope cap is base64 overhead plus 16 KiB.

Observe and persist the greatest local wall-clock time when inspecting/refreshing accepted state. A clock rollback blocks freshness until time catches up. No claim of a trusted external time oracle. Refreshes are serialized/coalesced with a six-hour normal refresh interval; explicit refresh can retry. Failed remote requests retain the accepted cache, and expired or rejected metadata cannot authorize fresh operations. Known revoked digests remain available even when a cache expires. Corrupt/unreadable trust history must be treated as unavailable, not as an empty trusted revocation list. The service reports explicit unconfigured, unavailable, fresh, offline-fresh, expired, clock-rollback, rejected and storage-error states. CM3 may display stale verified metadata with a clear status; CM4 must block new operations on non-fresh state, preserve known revocations even for local imports, and suspend sensitive marketplace capabilities when expired. No automatic deletion, update or permission grant.

## References and verification

- Node.js crypto Ed25519: https://nodejs.org/api/crypto.html
- TUF specification (design reference only): https://theupdateframework.github.io/specification/latest/

Synthetic unit tests exercise signatures, tampering, delegation rotation/rollback, immutable identities, historical revocations, fixed transport, coalescing, offline expiry, clock rollback, and corrupted/orphaned cache behavior using temporary directories. No real profile, game account or production key is used.
