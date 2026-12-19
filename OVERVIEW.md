# Constellation

Connect Claude, OpenAI, Grok, Gemini and OpenRouter to Paseo with your own API keys. Choose Constellation when starting a chat, or open its panel from an existing chat. You can ask Claude to use another service to make a picture, then let Claude inspect the saved file.

## Setup

Use Paseo 0.21.6 or later on a trusted private host. The plugin has loaded on Linux and macOS. Windows and native mobile layouts remain unverified. No vendor CLI is required. Open Settings → Plugins → Constellation, create an encrypted vault and save one key for each service you use. The host defaults cover all chats on that daemon. A workspace or chat can use its own key. A separate host needs its own setup. OpenRouter provides an optional single account for models it carries.

A vault passphrase unlocks the saved keys after a reload. Anyone with access to this host can potentially use unlocked credentials. Temporary storage is available for a trial. Losing the passphrase requires replacing stored credentials. History, instructions, artifacts and usage records are separate from the encrypted vault.

## Claude

Choose a Claude model and reasoning effort in the composer. In Inspect files mode, Claude can search the workspace and read PDFs with approval. Edit and run mode also supports the native editor and individual Bash commands on macOS and Linux. Shell state resets between commands.

PDFs travel inline by default. Enabling Files uploads PDFs in the chat context to the Anthropic workspace, where other keys may have access. The plugin requests deletion after each turn and sets a one-hour expiry. PDF bytes stay in local conversation history. Web search, the Opus advisor and automatic compaction can add charges.

## Tools and permissions

The chat panel lets you send a separate prompt directly to another service. Interactive agents with Paseo tool support can request a call and wait for approval in that panel. Direct sessions offer chat, inspection and editing modes. Approved shell commands run on the host without sandboxing. Inspect the command and outgoing data before allowing it.

Prompts, attachments, instructions and tool results go to the selected model service. A delegated request sends its own prompt and any selected input file to the second service. The result returns to the calling chat. Gateway requests can travel to downstream model vendors. Web tools and HTTP MCP servers can contact additional services. Files created by media tools stay in the active workspace. Each service bills separately.

Models, experimental controls, media formats and API entitlements vary by account. Prices and usage are estimates. Local limits cannot reverse a charge or guarantee a maximum bill. The initial release has been tested with simulated vendor responses.
