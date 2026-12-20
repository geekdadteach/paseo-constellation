# Pre-implementation review · 2026-12-20

Independent code review of 681aedc, before shared access. Scope includes the provider, tools, storage, RPCs, UI, usage accounting and both deployed network configurations. This is a source review and operational check, not a penetration test.

## Release blockers for sharing

* **Critical — trust boundary.** The plugin has one master key in worker memory. Every connected Paseo client can use unlocked credentials, change settings and approve tools. The host is the security boundary. Sharing a decrypted key, syncing keys.json with its passphrase, or accepting arbitrary upstream URLs would expand that exposure. Only relay fixed operations. Never route remote work to the Mac shell, filesystem, MCP servers, settings or history.
* **High — network identity.** The mini runs userspace Tailscale. A real connection to its tailnet IP reached a loopback-only listener and SSH showed 127.0.0.1. IP-based device approval would be wrong. Require an independently revocable credential per installation, authenticate the server and compare pairing codes on both screens. Treat a lost device as compromised.
* **High — spending.** Each worker records its own calls. A peer could underreport usage or bypass limits. Count requests at the key holder and measure upstream results there. A 24-hour stop checks past spend and outstanding unknown charges. It cannot cap the final bill for the next request. Media, batch and optional tools may lack complete prices. Keep unpriced activity visible. Use vendor limits where available.
* **High — privacy.** Sharing credentials also routes prompt content, attachments and responses through the hub. Remote clients must know this. Do not forward arbitrary headers, expose account-wide document or job APIs, or include upstream error bodies containing credential fragments.

## Remaining risks for everyday use

* Unlock is host-wide. Password AutoFill assists entry but cannot enforce biometrics. Reload locks the vault. There is no recovery facility for lost passphrases. A single offline or sleeping hub stalls shared work. Never retry paid requests automatically.
* Local chat records and attachments are outside the vault. History replay, provider switching and delegated requests may move sensitive context across services. The forget command clears active context only. A future retention policy should cover backups and artifacts too.
* File path filters and approval prompts are useful guardrails. Shell commands run as the host account and can read its files. Existing file checks are not an OS sandbox. Never approve untrusted commands. A privileged local process can alter plugin code.
* JSON state is rewritten synchronously, logs grow without bound and the UI shows a limited recent window. Avoid multiple writers to one data directory. Plan retention, export and invoice reconciliation before multi-user deployment.
* Testing gaps include native phone presentation, paid provider variations, disconnects during streaming and actual vendor invoices. A successful Claude turn verifies one path. No basis for calling every integration production-ready.

## Verification after implementation

Version 0.2.0 adds an opt-in TLS relay, a five-minute approval window, device revocation, host-side usage accounting and explicit locked-hub errors. The relay accepts enabled saved host keys only. Shared PDFs stay inline and batch operations remain on the hub. The risks above still apply to trusted processes and incomplete pricing.

The integration test used temporary directories and fake keys on Ubuntu and macOS. A real Tailscale connection denied an unapproved client, compared pairing codes, relayed a simulated Claude SDK stream and recorded cached tokens on the hub. The deployed pair separately returned an authenticated locked-vault response. Paid shared inference, physical phone rendering and long-duration usage remain unverified.
