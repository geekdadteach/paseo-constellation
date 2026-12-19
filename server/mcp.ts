import type { ProviderMcpServerConfig } from "@getpaseo/plugin/server/provider";
import { Safe } from "./state";
export type Servers = Readonly<Record<string, ProviderMcpServerConfig>>;
export function available(servers: Servers) {
  return Object.keys(servers).filter((k) => servers[k].type === "http");
}
export async function invoke(
  servers: Servers,
  name: string,
  tool: string,
  params: Record<string, unknown>,
  signal: AbortSignal,
) {
  if (!available(servers).includes(name))
    throw new Safe("Choose a configured HTTP MCP server.");
  const server = servers[name];
  if (server.type !== "http") throw new Safe("Only HTTP supported.");
  const url = new URL(server.url);
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
  )
    throw new Safe("MCP requires HTTPS or loopback.");
  const headers = new Headers(server.headers);
  headers.set("accept", "application/json, text/event-stream");
  headers.set("content-type", "application/json");
  let id = 0;
  async function send(method: string, body: any, notify = false) {
    const payload = {
      jsonrpc: "2.0",
      ...(notify ? {} : { id: ++id }),
      method,
      params: body,
    };
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
      redirect: "error",
    });
    if (!response.ok) throw new Safe("MCP server rejected request.");
    const sid = response.headers.get("mcp-session-id");
    if (sid) headers.set("mcp-session-id", sid);
    if (notify) {
      await response.body?.cancel();
      return;
    }
    let data: any;
    if (response.headers.get("content-type")?.includes("text/event-stream")) {
      const reader = response.body!.getReader(),
        decoder = new TextDecoder();
      let buf = "";
      try {
        while (!data) {
          const chunk = await reader.read();
          if (chunk.done) break;
          buf += decoder.decode(chunk.value, { stream: true });
          if (buf.length > 2000000) throw new Safe("MCP output too large.");
          const lines = buf.split(/\r?\n/);
          buf = lines.pop()!;
          for (const line of lines)
            if (line.startsWith("data:") && line.slice(5).trim()) {
              const evt = JSON.parse(line.slice(5));
              if (evt.id === id) data = evt;
            }
        }
      } finally {
        await reader.cancel();
      }
    } else data = await response.json();
    if (!data || data.id !== id || data.error || !data.result)
      throw new Safe("Invalid MCP response.");
    return data.result;
  }
  const init = await send("initialize", {
    protocolVersion: "2025-06-18",
    clientInfo: { name: "constellation", version: "0.1.0" },
    capabilities: {},
  });
  if (
    !["2025-03-26", "2025-06-18", "2025-11-25"].includes(init.protocolVersion)
  )
    throw new Safe("Unsupported MCP version.");
  headers.set("mcp-protocol-version", init.protocolVersion);
  await send("notifications/initialized", {}, true);
  const result = tool
    ? await send("tools/call", { name: tool, arguments: params })
    : await send("tools/list", {});
  return JSON.stringify(result).slice(0, 24000);
}
