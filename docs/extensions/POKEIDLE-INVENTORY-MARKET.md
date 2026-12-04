# PC4: Inventory & Market (visible read-only overview)

Companion 0.2.1 requires host >=0.4.14 <1.0.0. The SDK accepts exact version 3 / pokeidle.capture.v3 with inventory and market sections. Versions 1 and 2 retain their original data scopes; a new package version/digest requires renewed consent. The host chooses a fixed provider, not arbitrary extension code.

The initial inventory implementation was limited to a rendered category: the backpack hub contains category summaries, not the item cards, and the actual full inventory lives in private module state. The community market has different catalog, item-offer, and history surfaces. No supported full-state read interface has been established. This revision does not pretend to supply a complete live inventory or market catalog.

V3 captures already-rendered data immediately before the native game view is hidden, on an explicit Companion opening action and only with an existing read grant, an eligible visible account and a current package digest. Its temporary lease closes after the read. The normal panel continues its bounded 1s/5s reads. A captured sample can be shown as a clearly labeled non-live fallback, expiring after 15 seconds and cleared on revocation, disconnect, close or extension change. No automatic menu opening, game commands, network requests, storage reads, interception, debugging hooks, transaction or pagination actions.

Inventory: visible item/ball category cards, exact nonnegative safe integer quantities, explicit empty vs unavailable, max 100 rows, names max 120 characters. Already-decoded same-origin public item images in known asset directories may be copied into a 24x24 bounded PNG; no remote URL is sent to the shell. Unavailable or unsupported CSS strip icons fall back to a generic icon rather than guessing a sprite. Market: visible global RMT history gold totals and selected item gold offer unit prices, labeled separately; sprites for offers when a decoded item image is present. Exclude gems, transfers, buyer/seller identities and unrelated attributes. Nonempty results remain partial, not complete account inventory or market.

Manual validation: install/update the new package and grant its expanded read-only scope. Return to game and open an actual item category (not just the backpack hub), then click Companion while cards are visible. For market, open RMT and a selected item's gold offers or global price history. Current real account behavior remains unverified; synthetic Electron fixtures exercise image decode, pre-panel capture, unit/total distinctions, released lease and labeled fallback. Do not advance PC4 to automation without owner validation and a separate approved design for full inventory and market data access.

Build:
    corepack pnpm@10.34.0 extension:sdk:build
    node dist/extension-sdk/cli.mjs pack extensions/pokeidle-companion dist/pokeidle-companion-0.2.1.idleext 0.4.14
    node dist/extension-sdk/cli.mjs verify dist/pokeidle-companion-0.2.1.idleext 0.4.14
