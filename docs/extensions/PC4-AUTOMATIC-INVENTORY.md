# PC4.1: automatic backpack pilot (Companion 0.2.2)

The exact SDK provider pokeidle.autonomous.v4 requires renewed per-account digest-bound consent. Versions 1–3 keep their old scopes. The fixed host provider uses the official game's ordinary backpack UI to render item cards from the current account's own state, without user navigation. This is a UI-mediated source, not a structured protocol API or network interceptor. The source-neutral AccountOverviewState remains separate and unwired.

While the Companion is authorized, open and replacing the native view, a bounded synchronous sweep can run every 15 seconds per WebContents. It requires exact origin/path, economy mode, recognized Hunt activity and a unique visible backpack control with the common modal closed. It opens only the ordinary trainer/rare/stones/other inventory categories, using fixed controls; validates expected category/modal identity after each step; never clicks item cards, trash, banking, sacrifice, eggs, or transactions; deduplicates by the existing item/ball key; restores the originally closed modal. It stops at 100 rows or the between-category time budget; unexpected markup is unavailable. Empty/partial results are not proof of all possessions, or consistency with the server. Unsupported UI, another modal open, disconnected game, or hidden/disabled opener causes the scan to fail closed.

The game's normal UI may load sprite assets and its own price summaries as a consequence of opening a category. The host does not issue direct game requests or create any extra login, socket, protocol hook, credential access, or game write. No independent network polling. Fixed scope avoids unrelated controls; changes in the game's handlers and actual farm impact still require real manual validation. No claim that the game sends zero requests.

A main-owned sample is bound to account, generation, digest and grant revision, retained only in memory for up to 30 seconds, with its age shown independently of the 1s/5s Hunt display cadence. Failed scans, disconnect/revoke/close/navigation clear the usable sample; separate per-view rate gate limits repeated opening. Only already decoded supported same-origin item images are copied as bounded PNGs; unavailable sprites use a clearly generic fallback. No guarantee of all assets on the first sweep.

The automatic source does not yet fetch current market offers or history. V4 explicitly shows market unavailable rather than giving manual navigation instructions or misrepresenting historical averages as offers. No VIP setting mutation, automation rules, marketplace or PC5/PC6 work in this pilot. The full-state source, autonomous market, actual game compatibility, coverage and effect on economy/farming remain open acceptance gates. Keep PC4 draft until the owner validates the required end-to-end outcome.

Build:
    corepack pnpm@10.34.0 extension:sdk:build
    node dist/extension-sdk/cli.mjs pack extensions/pokeidle-companion dist/pokeidle-companion-0.2.2.idleext 0.4.14
    node dist/extension-sdk/cli.mjs verify dist/pokeidle-companion-0.2.2.idleext 0.4.14
