# PC4.3: RMT catalog summary pilot (Companion 0.2.4)

The owner approved v5 history on the real game. The v6 package adds a separately consented read of the current public native catalog, on the same 60-second automatic RMT visit. V1–V5 remain compatible, inventory and existing layout are preserved. Within RMT, History and Catalog are separate views.

The historical client documents exact item minimum gold prices in the native item catalog, and species-level minimum gold prices in the grouped Pokémon catalog. The host accepts only those two explicit row structures, with a unique gold price and positive exact safe integer. An exact numeric tooltip on the known price element may disambiguate an abbreviated displayed price. No name from individual Pokémon listings (which can include player-defined nicknames), seller/buyer, currency other than gold, item IDs, payment, or transaction data is exported by the new catalog projection. No executable listing or quantity is inferred from these aggregate prices.

Important: changing the native type filter can clear saved filters and species selection. The host therefore does not change filters, switch type, paginate, select listings, refresh manually, click economic buttons or inspect storage. The current public catalog may be Pokémon species or items; other views (favorites, private listings, ungrouped Pokémon listings), missing or unsupported data are unavailable. This is a filtered sample of up to 100 rows, not the complete market. No additional game requests beyond the previously approved normal RMT/history visit.

On opening RMT, the adapter remembers existing catalog row identities in the current DOM, waits within the same bounded 900ms observation window for replacement rows and history, and collects each independently. It does not read the initial cached rows. This is evidence of a rendered update, not independent confirmation of a fresh or correlated server response. A slow response, unchanged rows, empty result, or ambiguous markup is unavailable. The existing scoped cache expires at 120s and clears on lifecycle changes. Age represents local observation, not server quote time. No individual executable offers, stock quantities, or automation-grade market source is established yet.

Tests: previously approved v5 history and prior inventory regressions remain; v6 synthetic item catalog returns fresh exact gold minimum with abbreviated display, excludes gems and initial cached rows, while history remains separately visible and no extra trade actions occur. New SDK package 0.2.4 requires renewed explicit consent. Real game compatibility of v6, grouped species markup and effect on farming remain owner validation gates. Full listing/quantity/source and VIP controls are pending. Do not merge or start PC5.

Build:
    corepack pnpm@10.34.0 extension:sdk:build
    node dist/extension-sdk/cli.mjs pack extensions/pokeidle-companion dist/pokeidle-companion-0.2.4.idleext 0.4.14
    node dist/extension-sdk/cli.mjs verify dist/pokeidle-companion-0.2.4.idleext 0.4.14
