import { awsRequest } from "./aws";
import { claudeVendor } from "../shared/api";
import { createServer, type Server } from "node:https";
import { networkInterfaces } from "node:os";
import type { IncomingMessage, ServerResponse } from "node:http";
import { once } from "node:events";
import { vendor, model, type Vendor, type Usage } from "../shared/api";
import { Safe, route, reserve, snapshot, load, save } from "./state";
import {
  network,
  store,
  port,
  address,
  identity,
  code,
  digest,
  enroll,
  send,
  type Peer,
} from "./links";
import { bases, auth } from "./services";
import { estimate } from "./billing";

let server: Server | undefined,
  until = 0,
  changing = false;
const requests = new Map<string, Peer>();
const running = new Map<string, Set<AbortController>>();
function cancel(id: string) {
  running.get(id)?.forEach((c) => c.abort());
}
export function stop() {
  until = 0;
  requests.clear();
  running.forEach((_, id) => cancel(id));
  server?.close();
  server?.closeAllConnections();
  server = undefined;
}
export function status() {
  const { hub, link } = network();
  const display = ({ name, id }: Peer) => ({ name, code: code(hub!.cert, id) });
  return {
    mode: hub ? "hub" : link ? (link.active ? "linked" : "pending") : "off",
    online: !!server?.listening,
    ip: link?.ip,
    code: link ? code(link.cert, digest(link.token)) : undefined,
    adding: until > Date.now(),
    peers: hub?.peers.map(display) ?? [],
    pending:
      hub && until > Date.now() ? [...requests.values()].map(display) : [],
  };
}
export async function start() {
  const { hub } = network();
  if (!hub || server?.listening) return;
  const ip = Object.values(networkInterfaces())
    .flat()
    .find((x) => {
      try {
        return x && address(x.address);
      } catch {
        return false;
      }
    })?.address;
  const srv = createServer(
    {
      cert: hub.cert,
      key: hub.key,
      minVersion: "TLSv1.2",
      requestTimeout: 30000,
      headersTimeout: 10000,
    },
    (req, res) => {
      handle(req, res).catch(() => {
        if (res.headersSent) res.destroy();
        else res.writeHead(502).end();
      });
    },
  );
  srv.maxConnections = 32;
  server = srv;
  srv.on("error", () => {
    if (server === srv) server = undefined;
  });
  srv.listen(port, ip ?? "127.0.0.1");
  await once(srv, "listening");
}
export async function change(op: string, value: string) {
  if (changing) throw new Safe("Another sharing change is in progress.");
  changing = true;
  try {
    const n = network(),
      { hub, link } = n;
    if (op === "host" && !link) {
      if (!hub) {
        if (snapshot({}).vault !== "open")
          throw new Safe("Create or unlock your vault first.");
        store({ hub: identity() });
      }
      await start();
      return "Hub enabled. Use Add computer to pair a trusted device.";
    }
    if (op === "join" && !hub && !link) {
      const next = await enroll(value.trim());
      store({ link: next });
      return "Compare the code on the hub before approving.";
    }
    if (op === "check" && link) {
      const response = await send(
        link,
        "/check",
        Buffer.alloc(0),
        AbortSignal.timeout(8000),
      );
      const data = (await response.json()) as any;
      if (
        typeof data?.locked !== "boolean" ||
        !Array.isArray(data.providers) ||
        data.providers.some((v: unknown) => !vendor.safeParse(v).success)
      )
        throw new Safe("Invalid hub response.");
      store({ link: { ...link, active: true } });
      return data.locked
        ? "Approved. Unlock the vault on the hub."
        : "Hub online. Saved providers: " +
            (data.providers.join(", ") || "none");
    }
    if (op === "disconnect" && link) {
      store({});
      return "Disconnected. Revoke this entry on the hub too.";
    }
    if (hub) {
      if (op === "stop") {
        store({});
        stop();
        return "Sharing stopped. All pairings removed.";
      }
      if (op === "add" && server?.listening) {
        requests.clear();
        until = Date.now() + 300000;
        return "Pairing open for five minutes. Request access on the other computer, then refresh here.";
      }
      if (op === "revoke") {
        const p = hub.peers.find((p) => code(hub.cert, p.id) === value);
        if (p) {
          hub.peers = hub.peers.filter((x) => x !== p);
          store(n);
          cancel(p.id);
          return "Access revoked.";
        }
      }
      if (op === "allow" && until > Date.now()) {
        const p = [...requests.values()].find(
          (p) => code(hub.cert, p.id) === value,
        );
        if (p) {
          hub.peers.push(p);
          store(n);
          requests.clear();
          until = 0;
          return "Approved. Tap Finish pairing on the other computer.";
        }
      }
    }
    throw new Safe("Refresh Shared Vault and try again.");
  } finally {
    changing = false;
  }
}

const paths: Record<Vendor, RegExp> = {
  aws: /^\/messages(\/count_tokens)?$/,
  anthropic: /^\/messages(\/count_tokens)?$/,
  openai:
    /^\/(responses|audio\/(speech|transcriptions)|images\/(generations|edits))$/,
  gemini:
    /^\/(openai\/chat\/completions|models\/[a-zA-Z0-9._-]+:generateContent)$/,
  openrouter: /^\/chat\/completions$/,
  xai: /^\/(chat\/completions|images\/generations|videos\/generations|videos\/[\w-]{1,160})$/,
};
export async function handle(req: IncomingMessage, res: ServerResponse) {
  function fail(status: number) {
    res.writeHead(status, { connection: "close" }).end();
  }
  const url = req.url ?? "",
    { hub } = network();
  if (!hub || req.method !== "POST") return fail(403);
  const pairing = url === "/pair";
  const id = digest(req.headers.authorization?.replace(/^Bearer /, "") ?? "");
  const peer = hub.peers.find((p) => p.id === id);
  if (pairing) {
    if (until <= Date.now() || requests.size >= 12) return fail(409);
  } else if (!peer) return fail(403);
  const limit = pairing ? 512 : 48 * 1024 * 1024;
  const length = Number(req.headers["content-length"]);
  if (!Number.isSafeInteger(length) || length > limit || length < 0)
    return fail(400);
  const parts: Buffer[] = [];
  let size = 0;
  for await (const b of req) {
    size += b.length;
    if (size > limit) return fail(400);
    parts.push(b);
  }
  const bytes = Buffer.concat(parts);
  if (pairing) {
    const p = JSON.parse(bytes.toString());
    if (
      until <= Date.now() ||
      requests.size >= 12 ||
      typeof p.id !== "string" ||
      !/^[a-f0-9]{64}$/.test(p.id) ||
      hub.peers.some((x) => x.id === p.id) ||
      typeof p.name !== "string" ||
      !/^[a-zA-Z0-9._-]{1,64}$/.test(p.name)
    )
      return fail(400);
    requests.set(p.id, { name: p.name, id: p.id });
    res.end("{}");
    return;
  }
  if (!peer || !network().hub?.peers.some((p) => p.id === id)) return fail(403);
  const view = snapshot({});
  if (url === "/check") {
    res.end(
      JSON.stringify({
        locked: view.vault !== "open",
        providers: view.rows
          .filter((x) => x.key === "host")
          .map((x) => x.vendor),
      }),
    );
    return;
  }
  if (view.vault !== "open") return fail(423);
  const match = /^\/api\/([a-z]+)(\/.*)$/.exec(url);
  if (!match) return fail(400);
  const parsed = vendor.safeParse(match[1]);
  if (!parsed.success) return fail(400);
  const v = parsed.data,
    path = match[2];
  const key = route({}, v);
  if (key.label !== "host" || !key.secret) return fail(404);
  if (path === (v === "openrouter" ? "/key" : "/models") && !bytes.length) {
    const result =
      v === "aws"
        ? await awsRequest(path, null, AbortSignal.timeout(15000))
        : await fetch(bases[v] + path, {
            headers: auth(v, key.secret, path),
            redirect: "error",
            signal: AbortSignal.timeout(15000),
          });
    await result.body?.cancel();
    if (!result.ok) return fail(502);
    res.end('{"data":[]}');
    return;
  }
  if (!paths[v].test(path)) return fail(400);
  const content = req.headers["content-type"] ?? "";
  const form = /^multipart\/form-data; boundary=[\w-]+$/.test(content);
  const poll =
    v === "xai" &&
    path.startsWith("/videos/") &&
    path !== "/videos/generations";
  if (poll && !ownsJob(id, path.slice(8))) return fail(403);
  let body: any = {};
  if (form) {
    if (!["/images/edits", "/audio/transcriptions"].includes(path))
      return fail(400);
    const fields = await new Response(bytes, {
      headers: { "content-type": content },
    }).formData();
    if (fields.getAll("model").length !== 1) return fail(400);
    body.model = fields.getAll("model")[0];
  } else if (!poll) {
    if (content !== "application/json") return fail(400);
    body = JSON.parse(bytes.toString());
  }
  const pick = path.startsWith("/models/")
    ? path.slice(8, -16)
    : poll
      ? "video_status"
      : body.model;
  if (!model.safeParse(pick).success) return fail(400);
  const counting = path === "/messages/count_tokens";
  const chat =
    [
      "/messages",
      "/responses",
      "/chat/completions",
      "/openai/chat/completions",
    ].includes(path) || path.startsWith("/models/");
  const extended =
    body.context_management ||
    body.speed === "fast" ||
    body.modalities ||
    body.generationConfig?.responseModalities ||
    body.tools?.some(
      (t: any) =>
        t.type?.startsWith("web_") ||
        t.type?.startsWith("advisor") ||
        t.type === "code_execution_20260521" ||
        String(t.type ?? "").includes("toolset"),
    );
  const ttl = body.cache_control?.ttl ?? "off";
  if (!["off", "5m", "1h"].includes(ttl)) return fail(400);
  const action = !chat
    ? path.split("/")[1]
    : extended
      ? "extended"
      : claudeVendor(v)
        ? "chat " + ttl
        : "chat";
  // Shared calls must be self-contained. Keep server-side file and conversation references local.
  if (
    body.container?.id ||
    /"(file_id|file_uri|fileUri|fileData|previous_response_id|conversation|vector_store_ids|cachedContent|mcp_servers|context_management_id|item_reference)"\s*:/.test(
      JSON.stringify(body),
    ) ||
    body.tools?.some((tool: any) =>
      claudeVendor(v)
        ? tool.type &&
          ![
            "text_editor_20250728",
            "bash_20250124",
            "web_search_20250305",
            "web_fetch_20250910",
            "advisor_20260301",
            "code_execution_20260521",
            "browser_toolset_20260801",
            "computer_toolset_20260801",
          ].includes(tool.type)
        : tool.type !== "function",
    ) ||
    (path === "/responses" &&
      (body.store !== false ||
        body.input?.some?.((item: any) => item.type === "item_reference")))
  )
    return fail(400);
  if (!network().hub?.peers.some((p) => p.id === id)) return fail(403);
  if (route({}, v).label !== "host") return fail(423);
  let bill;
  if (!counting) {
    try {
      bill = reserve({}, v, pick, action);
    } catch {
      return fail(429);
    }
    bill.row.device = peer.name + " " + code(hub.cert, id);
  }
  const controller = new AbortController();
  const active = running.get(id) ?? new Set<AbortController>();
  running.set(id, active);
  active.add(controller);
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  try {
    const headers: Record<string, string> = {
      ...auth(v, (bill ?? key).secret!, path),
      "content-type": content,
    };
    if (claudeVendor(v)) {
      const beta = String(req.headers["anthropic-beta"] ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter((x) =>
          [
            "advisor-tool-2026-03-01",
            "compact-2026-01-12",
            "context-management-2025-06-27",
            "fast-mode-2026-02-01",
          ].includes(x),
        );
      if (beta.length) headers["anthropic-beta"] = beta.join(",");
    }
    const upstream =
      v === "aws"
        ? await awsRequest(
            path,
            body,
            controller.signal,
            headers["anthropic-beta"],
          )
        : await fetch(bases[v] + path, {
            method: poll ? "GET" : "POST",
            headers,
            body: poll ? undefined : bytes,
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(240000),
            ]),
            redirect: "error",
          });
    if (!upstream.ok || !upstream.body) {
      await upstream.body?.cancel();
      bill?.finish("uncertain");
      return fail(502);
    }
    const type = upstream.headers.get("content-type") ?? "application/json";
    res.writeHead(200, { "content-type": type });
    const buffers: Buffer[] = [];
    let total = 0;
    for await (const b of upstream.body as any) {
      total += b.length;
      if (total <= 8000000) buffers.push(b);
      if (!res.write(b))
        await once(res, "drain", { signal: controller.signal });
    }
    const data = total <= 8000000 ? Buffer.concat(buffers).toString() : "";
    if (v === "xai" && path === "/videos/generations" && data)
      saveJob(id, JSON.parse(data).request_id);
    const usage = chat ? measure(v, pick, ttl, data, type) : {};
    bill?.finish(
      chat && !usage.input && !usage.output ? "uncertain" : "done",
      usage,
    );
    res.end();
  } catch {
    bill?.finish("uncertain");
    throw new Error("Relay failed");
  } finally {
    active.delete(controller);
    if (!active.size) running.delete(id);
  }
}

function ownsJob(id: string, job: string) {
  return load<string[]>("video-" + id + ".json", []).includes(job);
}
function saveJob(id: string, job: string) {
  if (typeof job === "string")
    save(
      "video-" + id + ".json",
      [...load<string[]>("video-" + id + ".json", []), job].slice(-1000),
    );
}
export function measure(
  v: Vendor,
  pick: string,
  ttl: string,
  data: string,
  type: string,
): Partial<Usage> {
  if (!data) return {};
  let u: any;
  if (type.includes("text/event-stream")) {
    let done = false;
    for (const line of data.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const e = JSON.parse(line.slice(5));
      if (e.type === "message_start") u = e.message.usage;
      if (e.type === "message_delta") u = { ...u, ...e.usage };
      if (e.type === "message_stop") done = true;
    }
    if (!done) return {};
  } else {
    const d = JSON.parse(data);
    u = d.usage ?? d.usageMetadata;
  }
  if (!u) return {};
  if (claudeVendor(v)) return estimate(u, route({}, v, pick).config, ttl).patch;
  const hit =
    u.input_tokens_details?.cached_tokens ??
    u.prompt_tokens_details?.cached_tokens ??
    u.cachedContentTokenCount ??
    0;
  return {
    input: (u.input_tokens ?? u.prompt_tokens ?? u.promptTokenCount ?? 0) - hit,
    output:
      u.output_tokens ??
      u.completion_tokens ??
      (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
    hit,
  };
}
