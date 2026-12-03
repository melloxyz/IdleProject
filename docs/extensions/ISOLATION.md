# EE3: experimental execution boundary

The application remains declarative-only. This checkpoint is a verification-only experiment, not an installed extension runtime, SDK, or permission broker. No manifest or package can supply code, a preload, an entry point, URL, IPC channel, or executable payload. The production startup path does not create these windows.

## Proof design

Each synthetic probe has a random, ephemeral Chromium partition and hidden BrowserWindow with sandbox, context isolation, web security, no Node, no preload, no webview, no DevTools, and disabled dialogs. The one allowed top-level document is served in-process by a session-local HTTPS protocol handler. It never forwards a request. The session request filter rejects all subsequent requests and subresources; the document has deny-by-default CSP (including scripts, workers, network, forms, frames and base URL). Deny permissions and devices, navigation, redirects, popups, webview attachment and downloads. Trusted test code alone uses executeJavaScript to inspect the synthetic document; this is not exposed to a package or game. Dispose the window and clear its temporary session state. No persistent partition or real game profile is used.

The verification exercises two independent probes and a separate synthetic game-cookie partition in the existing isolated Electron test profile. It checks separate process IDs and sessions, absence of host bridges, denied permission requests, isolated same-origin cookies/storage, denied fetch, WebSocket and workers, zero loopback HTTP requests, blocked navigation/popups, controlled renderer crash with the shell and second probe surviving, and a pending operation whose deadline disposes the second window. The pure policy tests cover exact initial URL, partition namespace and deadline handling.

## Security gates and non-goals

This is evidence of specific boundaries on the tested Electron/platform combinations, not a complete sandbox certification. CSP and request interception are not a general network firewall. WebRTC, browser vulnerabilities, side channels, resource abuse, full renderer lifecycle, service worker/persistence evasion and OS-level CPU/memory isolation need separate adversarial proof before arbitrary executable packages are accepted. A pending-operation deadline is not proof of interruption of CPU-bound JavaScript or a memory quota. No generic executeJavaScript wrapper, Node vm, worker, debugger attachment, arbitrary IPC, package code loader or raw credentials are introduced. No production extension may run executable code. EE1 JSON-only validation remains mandatory.

EE4 must design the main-owned capability broker around trusted shell rendering and declarative packages, using exact account UUID, origin and generation, bounded sanitized read-only data and revocation. Any later executable runtime requires a separate approval and demonstrated stronger resource/network isolation. If unavailable, remain declarative-only. The PokeIdle reference extension must not require untrusted code execution.

The verification uses synthetic data only; no PokeIdle code, live game operations, remote server, new dependency or paid service.
