# IdleProject Extension SDK (schema 1)

Create native declarative extensions, not browser extensions. The SDK uses the same parser, inventory, digest and host-compatibility checks as the application. No dependencies are added and the SDK bundle is separate from the desktop executable.

## Quick start

Use Node 24 and pnpm 10.34.0 from the repository root, with the existing lockfile installed.

```sh
corepack pnpm@10.34.0 install --frozen-lockfile
corepack pnpm@10.34.0 extension:sdk:build
node dist/extension-sdk/cli.mjs pack examples/extensions/hello-panel dist/hello-panel.idleext 0.4.6
node dist/extension-sdk/cli.mjs verify dist/hello-panel.idleext 0.4.6
```

The final argument is the exact installed host version; the example targets 0.4.6 or later before 1.0.0. The SDK build directory is cleared on rebuild, so keep distributable packages elsewhere. The output parent must exist, output must end in .idleext, and existing files are never overwritten. Both commands print package identity, version, compatibility range, SHA-256, requested permissions and local-unverified provenance. Exit 1 denotes failure. Verification proves format/integrity/host compatibility, not publisher authenticity.

In IdleProject, open a compatible running HTTPS account, Settings > Extensions > Install or update, select the generated file, review the native confirmation, then enable the panel for that account. A compatible account and explicit panel consent are required for display. Close/restart the account, disable or uninstall to exercise the lifecycle. To update, increment extension version, package to a new output filename, and review the replacement; all existing consent is revoked.

## Authoring

Copy examples/extensions/hello-panel to a new directory. Edit extension.json (the authoring metadata) and panel.json (exact title/text object). extension.json uses the same required manifest fields except that resources is an explicit list of relative JSON paths, replacing files. The SDK constructs the final manifest inventory and SHA-256 from exact source bytes; never hand-edit the packaged envelope. Unlisted files are not read. Resources must be ordinary bounded files under the source directory; no traversal, symlinked child directories or resource symlinks. The SDK is intended for a trusted local developer filesystem, not concurrent hostile OS modification.

Use a unique lowercase publisher.name identifier, semantic version, exact stable engine interval such as >=0.4.6 <1.0.0, localized en name/description and optional pt/es/zh-Hans, universal scope or game scope with canonical HTTPS origins. Static panels use panel.render. The narrowly scoped dynamic dashboard resource supports the built-in PokeIdle read-only provider with panel.render and game.state.read; storage.local is not granted. See COMPANION-SDK.md for the versioned dynamic contract and package build. For static panels, panel.json must contain only title (1-80 chars) and text (1-2000 chars), without control/format characters; markup is never interpreted. See CONTRACT.md, REGISTRY.md, CENTER.md and AUDIT.md for the actual contract and gates.

Determinism is defined for the same metadata and resource bytes; changing whitespace or line endings can change the package digest. No compression, executable source, arbitrary IPC, game credentials, network requests, storage access, publisher signing, automatic publishing or marketplace. Future read-only adapters and dynamic native popups need separate contracts; no live game automation is provided by this SDK.
