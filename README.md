# Constellation

Connect Claude, OpenAI, Grok, Gemini and OpenRouter to Paseo with your own API keys. Choose Constellation when starting a chat, or open its panel from an existing chat. You can ask Claude to use another service to make a picture, then let Claude inspect the saved file.

## Setup

Use Paseo 0.21.6 or later on a trusted private host. The plugin has loaded on Linux and macOS. Windows and native mobile layouts remain unverified. No vendor CLI is required. Open Settings → Plugins → Constellation, create an encrypted vault and save one key for each service you use. The host defaults cover all chats on that daemon. A workspace or chat can use its own key. Additional hosts can pair with this vault. OpenRouter provides an optional single account for models it carries.

On iPhone, save the vault passphrase in Passwords with a distinct name for each host, such as “Constellation Mac mini”. Enable AutoFill under Settings → General → AutoFill & Passwords. Tap Vault passphrase → Passwords → Other Passwords, select the matching entry, authenticate if prompted and tap Unlock. iOS controls authentication and may allow a device passcode. Paseo plugins cannot require a biometric check. Only use AutoFill with a trusted host. The passphrase is sent to that host for unlocking. Passwords may sync across your devices according to your settings.

A vault passphrase unlocks the saved keys after a reload. Anyone with access to this host can potentially use unlocked credentials. Temporary storage is available for a trial. Losing the passphrase requires replacing stored credentials. History, instructions, artifacts and usage records are separate from the encrypted vault.

## Choose where Claude runs

Choose **Anthropic API · Claude …** for direct Anthropic billing or **AWS · Claude …** for Claude Platform on AWS. Existing Claude choices stay on the direct route. The two routes keep separate conversation context, usage and limits. A failed request never switches accounts. AWS cost estimates use the configured Claude rates and may differ from your AWS bill.

On a standalone computer or hub, the AWS option reads an owner-only `~/.claude/bedrock.env` on each request. It needs `ANTHROPIC_AWS_WORKSPACE_ID`, `AWS_REGION` and `ANTHROPIC_AWS_API_KEY`. It ignores the Claude Code switch, shell environment and default AWS profile. Constellation never saves the AWS key. Use **Claude on AWS → Test AWS connection** to list models. This tests access to the catalog, not permission for every model. AWS uses inline PDFs. Run batch jobs on the direct Anthropic route.

To share AWS, update both ends and select **Claude on AWS → Share Claude on AWS** on the unlocked hub. Approved computers then use the hub for AWS, even if they have their own file. Choose **Stop sharing Claude on AWS** to block new shared AWS calls. Locking Constellation blocks AWS use through the plugin until unlocked. The underlying file remains available to other software under your account.

## Shared Vault for your own computers

Use one always-on computer as the hub. Install Constellation on both hosts and connect them to the same trusted Tailscale network. Only the hub needs OpenSSL for initial certificate generation. Allow TCP 47681 on the tailnet. The listener binds a 100.64.0.0/10 interface or loopback for userspace forwarding. Do not expose it publicly.

1. On the hub, unlock the vault and save provider keys at Host level. Choose Shared Vault → Host this vault if hosting is off.
2. Choose Manage computers → Add computer. Pairing stays open for five minutes.
3. On the other computer, open Constellation, enter the hub's Tailscale IPv4 address and tap Request access. No local vault is required.
4. On the hub, open Manage computers → Refresh requests. Compare the 12-character codes on both screens. Only approve an exact match for a request you made. On the new computer tap Finish pairing. All steps can be done from one phone by switching Paseo hosts.
5. Use Check connection to see enabled providers. After a restart unlock the hub once. To remove a computer use Revoke access on the hub. Disconnect on a client only removes the local pairing. Stop sharing removes all pairings.

Every approved computer can spend on all enabled saved host keys, including keys added later. Prompts, attachments and responses travel through the hub. Tool execution and chat storage stay on the originating host. Local saved keys override sharing. Shared routing takes precedence over environment keys and never falls back on network failure. If a client already has a local vault, unlock that vault before using it. Environment, chat and workspace keys on the hub are never shared. The client selects models and settings.

The hub records requests with device names and applies its own provider limits. Both ledgers show the same shared calls, so do not add them together. Estimates can be incomplete. A stop based on previous usage can overshoot. Shared PDFs travel inline even when upload is enabled. Submit and manage Claude batches directly on the hub. Request size is limited to 48 MiB. A revoked call may already have incurred charges.

The client pins the hub TLS certificate and keeps a random bearer token in sharing.json under the private plugin data directory. The hub stores token hashes and its TLS private key in its own sharing.json. Protect these files like passwords. Revocation is per installation. If a machine is lost, revoke it on the hub. The certificate lasts five years. Stop sharing and re-pair to rotate it. Keep the hub awake and reachable. All connected users and local processes with account access must be trusted.

## Tools and permissions

The chat panel lets you send a separate prompt directly to another service. Interactive agents with Paseo tool support can request a call and wait for approval in that panel. Direct sessions offer chat, inspection and editing modes. Approved shell commands run on the host without sandboxing. Inspect the command and outgoing data before allowing it.

Prompts, attachments, instructions and tool results go to the selected model service. A delegated request sends its own prompt and any selected input file to the second service. The result returns to the calling chat. Gateway requests can travel to downstream model vendors. Web tools and HTTP MCP servers can contact additional services. Files created by media tools stay in the active workspace. Each service bills separately.

Models, experimental controls, media formats and API entitlements vary by account. Prices and usage are estimates. Local limits cannot reverse a charge or guarantee a maximum bill. The initial release has been tested with simulated vendor responses.

## Quick start

1. Unzip the distribution on the daemon host, then run the commands below from the extracted plugin directory. An already installed host only needs setup in Settings. The zip includes the SDK bundle, so the end user needs no build step.
2. Open Settings → Plugins → Constellation → Provider keys. Create a unique passphrase of at least 12 characters, save it in a password manager and confirm it. Choose Claude and save an Anthropic key. Test the saved key. Repeat for OpenAI or other optional providers. The test calls the remote key or model-list endpoint. It does not generate a response or verify every model entitlement.
3. Create a new chat with Constellation → Claude. Choose Inspect files if you want Claude to review images. Choose Edit and run with approval only for trusted projects.
4. Try “Ask OpenAI for a landscape illustration of a snowy train station. Save it here, show the path and review it with preview.” Review the exact brief before approving the image request. The file tool requires a separate approval to send a preview back. A local preview must be under 3 MB.
5. Use the Constellation agent panel or the client command `/constellation` for chat and workspace overrides. The panel also has a direct request form. It works independently of the chat model. The model does not receive a manual request's response automatically.
6. To use tools from existing compatible agents, ask the agent to use `constellation_api`. The agent may need to reopen or refresh to load newly attached tools. Open the chat panel to approve each call within four minutes. Background sessions do not get this tool. Client commands may be unavailable in drafts or with attachments.

```sh
paseo plugin install "$PWD"
paseo plugin ls paseo-constellation
paseo provider diagnostic constellation
```

## Credential behavior

- Precedence is chat, workspace, host, then a host environment variable if visible to the worker. The direct environment names are ANTHROPIC_API_KEY, OPENAI_API_KEY, XAI_API_KEY, GEMINI_API_KEY and OPENROUTER_API_KEY. A locked vault blocks new vendor requests until unlocked. In-flight work can still finish. Environment variables are managed outside the vault.
- Save a replacement to rotate a local key. In Advanced, remove an override to inherit the next available key. Blocking at any parent level overrides child settings. Removing locally does not revoke a vendor credential.
- The encrypted file is under the plugin worker's PASEO_HOME or the default ~/.paseo, in plugin-data/paseo-constellation/keys.json. It uses scrypt with a random salt and AES-256-GCM with a fresh nonce for each save via Node crypto. The passphrase is not written by the plugin to the vault or state. The unlocked worker retains keys in process memory as long as needed to use them. Lock after use. The host, other unsandboxed software and all connected users must be trusted. The scopes select billing credentials. They are not user access controls.
- If you lose the passphrase, disable the plugin, back up and move keys.json out of the plugin data directory, then re-enable, create a new vault and re-enter the keys. No key recovery mechanism exists. No credentials are included in the zip.
- Session transcripts, submitted attachments, tool results and project instructions can contain private data. The plugin stores those outside the vault as local JSON. The host may store its own copies. Remove data only after stopping the plugin and backing up records. The provider command `/forget` clears model context for that provider, keeping visible timeline items. The command `/compact` makes a paid summary and replaces the active model history. Switching provider families keeps distinct histories. A model or key change within a family can send earlier context to that new model or account.

## Supported routes

| Task | Services | Notes |
|---|---|---|
| Direct chat | Anthropic, OpenAI, xAI, Google, OpenRouter | Claude streams. Other adapters return completed messages. Change the actual model ID in Advanced. |
| Image generation | OpenAI, Gemini, xAI, OpenRouter | One result at a time. A gateway needs an image-capable model. |
| Image editing | OpenAI, Gemini, OpenRouter | Input is one workspace PNG, JPEG or WebP up to 12 MB. The entire file is sent, including any metadata. |
| Voice and transcription | OpenAI | Speech saves MP3. Transcription uploads a local audio file up to 12 MB. |
| Video | xAI | Start a job, then use video_status with the job ID for the provider URL. Download it before it expires. |
| Batch | Anthropic | Enter a JSON array of 1–10 prompts. Use the returned ID for status, cancellation or results. Output in the panel is limited to 50,000 characters. The vendor may retain results and process some jobs before cancellation. |
| Project analysis | Claude | Pick Sonnet 5.5, Opus 5.5, Haiku 5.5 or Fable 5.2 in the model picker. Summarized reasoning and tool calls show in the timeline. Image attachments, file search, approved local preview and PDF reading, optional web search and fetch, effort, five-minute or hourly prompt caching, optional Opus advisor and threshold compaction betas. Availability varies by model. |
| Project changes | Direct agents | Listing and small text reads, single-match replacement, exclusive file creation and shell with approval. Review changes with version control. No automatic rollback. |
| MCP | Direct agents in edit mode | Configured HTTP servers over HTTPS or local loopback. Explicit list and call with approval. No executable transport or interactive OAuth flow. |
| Structured output | Claude and OpenAI | Provider protocol output schemas, subject to vendor schema constraints. |

## Claude settings on mobile

In Agent settings, choose Claude effort. Default uses the model’s normal setting. Low suits quick questions, Medium suits everyday work, and High suits debugging. Extra high and Max can spend more time and tokens on difficult tasks. Changes apply to the next message. Reuse repeated input controls prompt caching. Five minutes suits an active chat. An hour can help with longer breaks, but has a higher initial write cost.

Open Constellation → Claude settings explained for the full guide, including optional features and what each mode permits. The same guide appears in Provider keys and in the chat panel opened with `/constellation`.

## Claude tools and documents

In Edit and run mode Claude can use its native text editor to view line ranges, create files, replace one match or insert after a line. Use line zero to prepend. Each native editor operation asks for approval. On macOS and Linux each approved Bash command starts a fresh process in the workspace. Changes to the current directory and shell variables do not carry over. Windows uses the terminal tool.

PDF reads send up to 5 MB to Claude. By default the bytes travel inline. The optional Files control uploads PDFs in the current context to the Anthropic workspace, where other API keys for that workspace may have access. The plugin reuses IDs during a turn, requests deletion when the turn ends, and sets a one-hour expiration as a fallback. Local chat history still contains the PDF bytes. Claude can cite document pages in free-text answers. Structured output disables document citations.

Usage estimates include reported web searches, advisor and compaction tokens, separate five-minute and hourly cache writes, and the Haiku 5.5 rate increase above 100,000 prompt tokens. The Opus advisor is unavailable with Fable. The USD stop continues to block web, advisor and automatic compaction requests.

## Limits and privacy

Advanced settings accept rolling 24-hour request limits per vendor at each scope. Limits include attempts. Successful video and batch status checks release their slot. Batch submission counts once for up to ten jobs. The dollar stop checks known prior estimated spend and blocks unknown charges and unsupported products when enabled. It can overshoot by a request. Use vendor-side controls for billing. Sonnet 5.5, Opus 5.5, Haiku 5.5 and Fable 5.2 estimates use built-in standard rates, and users can supply current per-million prices for other models. Extra services, beta calls, differing tiers and provider pricing changes are not fully reflected. The activity summary covers the latest 100 calls. An uncertain status means to check the vendor's records before resubmitting. Paid submissions are not automatically retried.

The plugin targets one owner with trusted private computers. Never type credentials into a chat. A model can request file reads or shell commands that reveal sensitive information. Read-only file filters do not contain shell commands. Approving an MCP call can also authorize changes on a remote system. Use only trusted servers and projects. Media output files use unique names with the constellation- prefix. No cross-host secret synchronization, unattended OS keychain unlock, automatic image revision loop, isolated browser control or hosted-agent infrastructure is included.

## Development and tests

Use Node 22. The pinned dependency tree is in package-lock.json. Run npm ci, npm run build, npm run typecheck and npm test. The generated server/anthropic.js bundles the official SDK for Paseo's plugin loader. The adjacent declaration describes the narrow stream interface used by this plugin. Third-party notices are included. Tests use synthetic keys, isolated temporary directories and intercepted HTTP. The provider loads on Linux with Paseo 0.21.6 and on macOS with Paseo 0.22.1. The listing images show the Mac desktop app in dark mode at 1200 and 445 pixels wide. Native mobile rendering and production account calls remain unverified. Before public submission, test real model calls and permission recovery on a trusted host and follow the [registry instructions](https://paseo.sh/docs/plugins/publishing.md).
