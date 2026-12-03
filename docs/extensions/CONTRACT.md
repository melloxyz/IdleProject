# Native extension contract (schema 1)

EE1 is a validation foundation, not an extension installer, runtime, browser extension API, marketplace or publicly stable SDK. No package can be loaded or activated by the application in this checkpoint. The workspace and game sessions remain unchanged.

## Manifest

A package has exactly one root `manifest.json` and zero to 32 declared JSON resources. All files are UTF-8 JSON without a byte-order mark. Unknown manifest fields, executable entrypoints, unsupported schema versions, unknown permissions and duplicate JSON keys are rejected.

Example (synthetic, no external service is contacted):

```json
{
  "schemaVersion": 1,
  "id": "example.reader",
  "version": "1.0.0",
  "engine": ">=0.4.0 <0.6.0",
  "name": { "en": "Example reader", "pt": "Leitor de exemplo", "es": "Lector de ejemplo", "zh-Hans": "示例读取器" },
  "description": { "en": "Synthetic read-only extension" },
  "scope": { "kind": "game", "origins": ["https://example.test"] },
  "permissions": ["game.state.read", "panel.render"],
  "files": []
}
```

- Identity: exactly two lowercase publisher/name segments (letter followed by up to 31 lowercase letters, digits or hyphens). Namespace claims are not authenticated by this syntax.
- Version: bounded SemVer core with optional prerelease, without build metadata (one unambiguous package version identity). Engine range is the intentionally narrow subset `>=X.Y.Z <X.Y.Z` with inclusive lower/exclusive upper stable versions; current prerelease app versions are not accepted in schema 1.
- Metadata: English required; Portuguese, Spanish and Simplified Chinese optional with English fallback to be applied by the future UI. Plain text only, names up to 100 UTF-16 units, descriptions up to 1000. The validator returns stable, non-localized error codes for future UI localization; no user-visible messages or UI added.
- Scope: universal is exactly `{"kind":"universal"}`; game scope has 1 to 16 distinct canonical HTTPS origins. No wildcard, userinfo, path, query, fragment or implicit normalization. Matching requires the caller to supply an actual canonical origin, not a URL. Universal scope cannot request game state access.
- Permission vocabulary: `game.state.read` (future sanitized read-only game projection), `panel.render` (future trusted declarative panel), `storage.local` (future scoped storage). No grants or operations implemented. All permissions are requests, never authority; absence is deny.
- Resource descriptor: exactly `path`, `size` (positive integer bytes), `sha256` (64 lowercase hex). Only lowercase ASCII relative .json paths; up to six segments, 192 characters, no traversal, absolute path, backslash, percent escape, dot segment, Windows device name, reserved object key or case variant. No scripts, stylesheets, HTML, images or archive entries in this schema. Data resource shape/contribution schemas are deferred; valid JSON does not authorize rendering or interpretation.

## Validation boundaries and threat model

The shared manifest parser rejects ambiguous duplicate/escaped-equivalent keys and prototype-related keys, nonfinite values and excessive depth/structural tokens. It returns frozen normalized metadata. Manifest max 64 KiB; each resource max 256 KiB; entire in-memory package max 1 MiB including manifest; 32 JSON resources; depth 32; 40,000 structural/string tokens per document. Main-side package validator checks exact inventory, copies bytes, rejects invalid UTF-8, verifies actual sizes and SHA-256, validates resource JSON, and checks compatibility. Error codes contain no package contents or paths.

SHA-256 verifies consistency with the supplied manifest, not publisher identity, authenticity or safety. EE1 has no archive extractor, filesystem write, network, game access, IPC, installation, registry, account grants, or code execution. The in-memory input is an internal typed interface, not an exposed IPC endpoint. EE2 must validate archive headers/paths/symlinks/duplicates and compressed/uncompressed quotas before allocating, maintain an immutable verified snapshot through install, confirm provenance and review permissions, handle collisions/escalation and atomically persist or roll back. Never trust a caller's manifest object or a digest alone as authorization. Later phases must authorize against exact live origin, extension identity, stable account ID and current generation, revoke on navigation and disable, and never expose credentials or raw session databases.

Synthetic tests only; no game protocol, private research, third-party code or account data included.
