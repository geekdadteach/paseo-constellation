# Constellation

Connect Claude, OpenAI, Grok, Gemini and OpenRouter to Paseo with your own API keys. Choose Constellation when starting a chat, or open its panel from an existing chat. You can ask Claude to use another service to make a picture, then let Claude inspect the saved file.

## Setup

This package contains no API keys. You enter your own keys, which are stored in the encrypted vault on the host, read from host environment variables, or read from your `~/.claude/bedrock.env` for AWS.

Use Paseo 0.21.6 or later on a trusted private host. The plugin has loaded on Linux and macOS. Windows and native mobile layouts remain unverified. No vendor CLI is required. Open Settings → Plugins → Constellation, create an encrypted vault and save one key for each service you use. The host defaults cover all chats on that daemon. A workspace or chat can use its own key. Additional hosts can pair with this vault. OpenRouter provides an optional single account for models it carries.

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

## Claude

Choose a Claude model and reasoning effort in the composer. In Inspect files mode, Claude can search the workspace and read PDFs with approval. Edit and run mode also supports the native editor and individual Bash commands on macOS and Linux. Shell state resets between commands.

PDFs travel inline by default. Enabling Files uploads PDFs in the chat context to the Anthropic workspace, where other keys may have access. The plugin requests deletion after each turn and sets a one-hour expiry. PDF bytes stay in local conversation history. Web search, the Opus advisor, automatic compaction, hosted code execution and Fast mode can add charges.

Optional Claude controls in the composer:

- Hosted code execution and document skills run on the provider. Generated files download into `constellation/` in the workspace, then the plugin requests deletion of the remote copies. Shared Vault cannot download those files or reuse a hosted container across steps.
- Automation browser and desktop control are separate switches. Each action waits for approval. The browser is a separate Chrome or Chromium window, not your everyday profile. Desktop control uses the real screen on macOS or Linux X11.
- Count input before sending asks the provider to count tokens, then waits for approval. Counting already sends the input.
- Fast mode is direct Anthropic only (Opus 5.5, Fable 5.2, Mythos 5.2). AWS does not offer it.
- Clear older context can drop tool results or reasoning on the provider side. Local history is kept. Automatic summaries still have their own switch and a token threshold.

## Tools and permissions

The chat panel lets you send a separate prompt directly to another service. Interactive agents with Paseo tool support can request a call and wait for approval in that panel. Direct sessions offer chat, inspection and editing modes. Approved shell commands run on the host without sandboxing. Inspect the command and outgoing data before allowing it.

Prompts, attachments, instructions and tool results go to the selected model service. A delegated request sends its own prompt and any selected input file to the second service. The result returns to the calling chat. Gateway requests can travel to downstream model vendors. Web tools and HTTP MCP servers can contact additional services. Files created by media tools stay in the active workspace. Each service bills separately.

Models, experimental controls, media formats and API entitlements vary by account. Prices and usage are estimates. Local limits cannot reverse a charge or guarantee a maximum bill. The initial release has been tested with simulated vendor responses.
