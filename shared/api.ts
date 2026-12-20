import { z } from "zod";
import { defineRpc } from "@getpaseo/plugin";
export const vendors = [
  "anthropic",
  "aws",
  "openai",
  "xai",
  "gemini",
  "openrouter",
] as const;
export const vendor = z.enum(vendors);
export type Vendor = z.infer<typeof vendor>;
export const claudeVendor = (v: string) => v === "anthropic" || v === "aws";
export const names = {
  anthropic: "Anthropic API",
  aws: "Claude on AWS",
  openai: "OpenAI",
  xai: "Grok",
  gemini: "Gemini",
  openrouter: "OpenRouter",
};
export const defaults: Record<Vendor, string> = {
  anthropic: "claude-sonnet-5-5",
  aws: "claude-sonnet-5-5",
  openai: "gpt-5.4",
  xai: "grok-4.3",
  gemini: "gemini-2.5-flash",
  openrouter: "anthropic/claude-sonnet-4.6",
};
export const images: Partial<Record<Vendor, string>> = {
  openai: "gpt-image-1.5",
  xai: "grok-imagine-image-2.0",
  gemini: "gemini-2.5-flash-image",
  openrouter: "google/gemini-2.5-flash-image",
};
export const model = z.string().regex(/^[a-zA-Z0-9_.:/-]{1,140}$/);
export const settings = z.object({
  model: model.optional(),
  image: model.optional(),
  budget: z.number().positive().optional(),
  limit: z.number().int().min(0).max(100000).optional(),
  price: z.number().nonnegative().optional(),
  out: z.number().nonnegative().optional(),
  read: z.number().nonnegative().optional(),
  shareAws: z.boolean().optional(),
  disabled: z.boolean().optional(),
});
export type Settings = z.infer<typeof settings>;
export const scoped = z.object({
  workspace: z.string().max(256).optional(),
  chat: z.string().max(256).optional(),
});
export type Scope = z.infer<typeof scoped>;
export const usage = z.object({
  device: z.string().optional(),
  at: z.number(),
  id: z.string(),
  vendor,
  model: z.string(),
  action: z.string(),
  status: z.string(),
  input: z.number(),
  output: z.number(),
  hit: z.number(),
  write: z.number(),
  writeHour: z.number().optional(),
  advisorTokens: z.number().optional(),
  searches: z.number().optional(),
  usd: z.number().optional(),
  saving: z.number().optional(),
  file: z.string().optional(),
});
export type Usage = z.infer<typeof usage>;
const device = z.object({ name: z.string(), code: z.string() });
const status = z.object({
  sharing: z
    .object({
      mode: z.string(),
      online: z.boolean(),
      ip: z.string().optional(),
      code: z.string().optional(),
      adding: z.boolean(),
      peers: z.array(device),
      pending: z.array(device),
    })
    .optional(),
  vault: z.enum(["locked", "open", "none"]),
  rows: z.array(
    z.object({
      vendor,
      key: z.string(),
      local: z.boolean(),
      config: settings,
      effective: settings,
      count: z.number(),
    }),
  ),
  usage: z.array(usage),
  pending: z.array(z.object({ id: z.string(), detail: z.string() })),
  memory: z.string(),
  note: z.string(),
});
export type Snapshot = z.infer<typeof status>;
export const control = defineRpc({
  name: "constellation.control",
  input: z.object({
    scope: scoped,
    op: z.enum([
      "host",
      "join",
      "add",
      "allow",
      "check",
      "disconnect",
      "stop",
      "revoke",
      "view",
      "save",
      "remove",
      "lock",
      "unlock",
      "approve",
      "deny",
      "memory",
      "test",
    ]),
    vendor: vendor.optional(),
    temporary: z.boolean().optional(),
    key: z.string().trim().max(8192).optional(),
    pass: z.string().max(512).optional(),
    config: settings.optional(),
    text: z.string().max(10000).optional(),
  }),
  output: status,
});
export const media = z.object({
  provider: vendor,
  action: z.enum([
    "batch",
    "batch_status",
    "batch_results",
    "batch_cancel",
    "ask",
    "image",
    "edit",
    "speech",
    "transcribe",
    "video",
    "video_status",
  ]),
  prompt: z.string().max(30000),
  file: z.string().max(512).optional(),
  model: model.optional(),
});
export type Request = z.infer<typeof media>;
export const manual = defineRpc({
  name: "constellation.manual",
  input: z.object({ agent: z.string().min(1), request: media }),
  output: z.object({ text: z.string() }),
});

export const claudeModels = [
  {
    id: "claude-sonnet-5-5",
    label: "Claude Sonnet 5.5",
    price: 2,
    read: 0.1,
    out: 10,
  },
  {
    id: "claude-opus-5-5",
    label: "Claude Opus 5.5",
    price: 4,
    read: 0.2,
    out: 20,
  },
  {
    id: "claude-haiku-5-5",
    label: "Claude Haiku 5.5",
    price: 0.1,
    read: 0.01,
    out: 0.5,
  },
  {
    id: "claude-fable-5-2",
    label: "Claude Fable 5.2",
    price: 8,
    read: 0.2,
    out: 40,
  },
] as const;
