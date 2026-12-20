import { awsRequest } from "./aws";
import { claudeVendor } from "../shared/api";
import { estimate } from "./billing";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { type Request, type Scope, type Vendor } from "../shared/api";
import { route, reserve, forget, Safe, message } from "./state";
import { local, read } from "./files";
import { sharedKey } from "./state";
import { relay } from "./links";
export function auth(v: Vendor, key: string, path: string) {
  const headers: Record<string, string> =
    v === "anthropic"
      ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
      : v === "gemini" && !path.startsWith("/openai/")
        ? { "x-goog-api-key": key }
        : { authorization: "Bearer " + key };
  return headers;
}
export const bases = {
  aws: "https://relay.invalid/v1",
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  xai: "https://api.grok.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  openrouter: "https://openrouter.ai/api/v1",
};
export async function http(
  v: Vendor,
  key: string,
  path: string,
  body: any,
  signal: AbortSignal,
  method?: "DELETE",
) {
  if (v === "aws" && key !== sharedKey)
    return awsRequest(
      path,
      body,
      signal,
      undefined,
      method ?? (body ? "POST" : "GET"),
    );
  const headers = auth(v, key, path);
  const form = body instanceof FormData;
  if (body && !form) headers["content-type"] = "application/json";
  const init = {
    headers,
    body: body ? (form ? body : JSON.stringify(body)) : undefined,
    method: method ?? (body ? "POST" : "GET"),
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
  } as any;
  const res =
    key === sharedKey
      ? await relay(v, path, new Request(bases[v] + path, init))
      : await fetch(bases[v] + path, init);
  if (!res.ok) {
    let detail: string | undefined;
    try {
      const j: any = await res.json();
      detail = j?.error?.message ?? j?.error ?? j?.message;
      if (typeof detail !== "string") detail = undefined;
    } catch {}
    throw { status: res.status, detail };
  }
  return res;
}
export async function test(s: Scope, v: Vendor) {
  const r = route(s, v);
  if (!r.secret) throw new Safe("No available key.");
  const data: any = await (
    await http(
      v,
      r.secret,
      v === "openrouter" ? "/key" : "/models",
      null,
      AbortSignal.timeout(15000),
    )
  ).json();
  return (
    "Connected. " +
    (Array.isArray(data.models ?? data.data)
      ? (data.models ?? data.data)
          .slice(0, 8)
          .map((a: any) => a.id ?? a.name)
          .join(", ")
      : "")
  );
}
export function mime(b: Buffer) {
  if (b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a")
    return "image/png";
  if (b.subarray(0, 3).toString("hex") === "ffd8ff") return "image/jpeg";
  if (
    b.subarray(0, 4).toString() === "RIFF" &&
    b.subarray(8, 12).toString() === "WEBP"
  )
    return "image/webp";
  throw new Safe("Expected PNG, JPEG or WebP.");
}
export function select(s: Scope, r: Request) {
  const v = r.provider,
    c = route(s, v).config;
  const m =
    r.model ??
    (r.action === "ask" || r.action.startsWith("batch")
      ? c.model
      : r.action === "speech"
        ? "gpt-4o-mini-tts"
        : r.action === "transcribe"
          ? "gpt-4o-mini-transcribe"
          : r.action.startsWith("video")
            ? "grok-imagine-video-1.5"
            : c.image);
  if (
    !m ||
    !{
      batch: v === "anthropic",
      batch_status: v === "anthropic",
      batch_results: v === "anthropic",
      batch_cancel: v === "anthropic",
      ask: true,
      image: !claudeVendor(v),
      edit: ["gemini", "openai", "openrouter"].includes(v),
      speech: v === "openai",
      transcribe: v === "openai",
      video: v === "xai",
      video_status: v === "xai",
    }[r.action]
  )
    throw new Safe("Unsupported provider for this action.");
  return m;
}
export function details(s: Scope, r: Request) {
  return (
    JSON.stringify({ ...r, model: select(s, r) }, null, 2) +
    "\nCost unknown. The response goes to this chat. Media is saved in the workspace."
  );
}
export async function service(
  s: Scope,
  cwd: string,
  r: Request,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const v = r.provider,
    m = select(s, r),
    a = r.action,
    p = r.prompt;
  const file =
    a === "transcribe" || a === "edit"
      ? read(cwd, r.file ?? "", 12000000)
      : null;
  const type = file && a === "edit" ? mime(file) : "";
  const uri =
    file && type
      ? "data:" + type + ";base64," + file.toString("base64")
      : undefined;
  if (a.startsWith("batch") && route(s, v).label === "shared")
    throw new Safe("Run batch jobs on the vault host.");
  const bill = reserve(s, v, m, a);
  const call = async (path: string, body: any) =>
    http(v, bill.secret, path, body, signal);
  const json = async (path: string, body: any): Promise<any> =>
    (await call(path, body)).json();
  try {
    let text = "",
      bytes: Buffer | undefined,
      u: any;
    if (a === "batch") {
      const prompts = JSON.parse(p);
      if (
        !Array.isArray(prompts) ||
        !prompts.length ||
        prompts.length > 10 ||
        prompts.some((x) => typeof x !== "string" || !x)
      )
        throw new Safe("Expected a JSON array of 1–10 prompts.");
      const d = await json("/messages/batches", {
        requests: prompts.map((content, i) => ({
          custom_id: "task-" + i,
          params: {
            model: m,
            max_tokens: 4096,
            messages: [{ role: "user", content }],
          },
        })),
      });
      bill.row.file = d.id;
      text = "Batch submitted: " + d.id;
    } else if (a.startsWith("batch_")) {
      if (!/^msgbatch_[a-zA-Z0-9_-]+$/.test(p))
        throw new Safe("Invalid batch ID.");
      const path = "/messages/batches/" + p;
      if (a === "batch_results")
        text = await (await call(path + "/results", null)).text();
      else {
        const d = await json(
          path + (a === "batch_cancel" ? "/cancel" : ""),
          a === "batch_cancel" ? {} : null,
        );
        text = JSON.stringify({
          status: d.processing_status,
          counts: d.request_counts,
        });
      }
    } else if (a === "ask") {
      let d: any;
      if (claudeVendor(v)) {
        d = await json("/messages", {
          model: m,
          messages: [{ role: "user", content: p }],
          max_tokens: 4096,
        });
        text = d.content
          .filter((x: any) => x.type === "text")
          .map((x: any) => x.text)
          .join("");
        if (d.stop_reason === "max_tokens")
          text += "\n[Answer truncated at the token limit.]";
      } else if (v === "gemini") {
        d = await json(
          "/models/" + encodeURIComponent(m) + ":generateContent",
          { contents: [{ parts: [{ text: p }] }] },
        );
        text = d.candidates[0].content.parts
          .filter((x: any) => !x.thought)
          .map((x: any) => x.text)
          .join("");
      } else if (v === "openai") {
        d = await json("/responses", {
          model: m,
          input: p,
          store: false,
          max_output_tokens: 4096,
        });
        text = d.output
          .flatMap((x: any) => x.content ?? [])
          .map((x: any) => x.text)
          .join("");
      } else {
        d = await json("/chat/completions", {
          model: m,
          messages: [{ role: "user", content: p }],
          max_tokens: 4096,
        });
        text = d.choices[0].message.content;
      }
      u = d.usage ?? d.usageMetadata;
    } else if (a === "speech") {
      bytes = Buffer.from(
        await (
          await call("/audio/speech", {
            model: m,
            voice: "alloy",
            input: p,
            response_format: "mp3",
          })
        ).arrayBuffer(),
      );
    } else if (a === "transcribe" && file) {
      const form = new FormData();
      form.set(
        "file",
        new Blob([new Uint8Array(file)]),
        "audio." + r.file!.split(".").pop(),
      );
      form.set("model", m);
      text = (await json("/audio/transcriptions", form)).text;
    } else if (a === "video") {
      const d = await json("/videos/generations", { model: m, prompt: p });
      text = "Use video_status with prompt set to " + d.request_id;
      bill.row.file = d.request_id;
    } else if (a === "video_status") {
      if (!/^[\w-]{1,160}$/.test(p)) throw new Safe("Invalid video ID.");
      const d = await json("/videos/" + p, null);
      text = d.video?.url ?? d.status;
    } else if (v === "gemini") {
      const d = await json(
        "/models/" + encodeURIComponent(m) + ":generateContent",
        {
          contents: [
            {
              parts: [
                { text: p },
                ...(file
                  ? [
                      {
                        inlineData: {
                          mimeType: type,
                          data: file.toString("base64"),
                        },
                      },
                    ]
                  : []),
              ],
            },
          ],
          generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
        },
      );
      bytes = Buffer.from(
        d.candidates[0].content.parts.find(
          (x: any) => x.inlineData && !x.thought,
        ).inlineData.data,
        "base64",
      );
    } else if (v === "openrouter") {
      const d = await json("/chat/completions", {
        model: m,
        modalities: ["image", "text"],
        messages: [
          {
            role: "user",
            content: uri
              ? [
                  { type: "text", text: p },
                  { type: "image_url", image_url: { url: uri } },
                ]
              : p,
          },
        ],
      });
      bytes = Buffer.from(
        d.choices[0].message.images[0].image_url.url.split(",")[1],
        "base64",
      );
    } else {
      let d: any;
      if (file) {
        const f = new FormData();
        f.set(
          "image",
          new Blob([new Uint8Array(file)], { type }),
          "reference." + type.split("/")[1],
        );
        f.set("model", m);
        f.set("prompt", p);
        d = await json("/images/edits", f);
      } else
        d = await json("/images/generations", {
          model: m,
          prompt: p,
          n: 1,
          ...(v === "xai" ? { response_format: "b64_json" } : {}),
        });
      bytes = Buffer.from(d.data[0].b64_json, "base64");
    }
    if (bytes) {
      if (!bytes.length || bytes.length > 25000000)
        throw new Safe("Invalid media size.");
      const ext = a === "speech" ? "mp3" : mime(bytes).split("/")[1];
      const name = "constellation-" + randomUUID() + "." + ext;
      fs.writeFileSync(local(cwd, name), bytes, { flag: "wx", mode: 0o600 });
      bill.row.file = name;
      text = "Saved " + name;
    }
    if (!text) throw new Safe("No output returned.");
    const hit =
      u?.prompt_tokens_details?.cached_tokens ??
      u?.input_tokens_details?.cached_tokens ??
      u?.cache_read_input_tokens ??
      0;
    if (claudeVendor(v) && u)
      bill.finish("done", estimate(u, route(s, v, m).config, "5m").patch);
    else
      bill.finish("done", {
        input:
          (u?.input_tokens ?? u?.prompt_tokens ?? u?.promptTokenCount ?? 0) -
          (claudeVendor(v) ? 0 : hit),
        output:
          u?.output_tokens ??
          u?.completion_tokens ??
          u?.candidatesTokenCount ??
          0,
        hit,
      });
    if (a === "batch_status" || a === "video_status") forget(bill.row);
    return text.slice(0, 50000);
  } catch (e) {
    bill.finish("uncertain");
    throw new Safe(message(e));
  }
}
