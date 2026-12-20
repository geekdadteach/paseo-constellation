import {
  randomUUID,
  randomBytes,
  scryptSync,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import {
  vendors,
  type Scope,
  type Vendor,
  type Settings,
  type Usage,
  type Snapshot,
  defaults,
  images,
  claudeModels,
} from "../shared/api";
import { hasAwsFile } from "./aws";
import { claudeVendor } from "../shared/api";
import { network } from "./links";
export const sharedKey = "constellation:relay-only";
export class Safe extends Error {}
function detail(e: any) {
  const raw = e?.error?.error?.message ?? e?.error?.message ?? e?.detail;
  return typeof raw === "string" && raw
    ? " " +
        raw
          .replace(/[\r\n]+/g, " ")
          .replace(/(sk|key|Bearer)[-_ ]?[A-Za-z0-9_-]{16,}/g, "[redacted]")
          .slice(0, 300)
    : "";
}
export function message(e: any) {
  if (e instanceof Safe) return e.message;
  if (e?.cause instanceof Safe) return e.cause.message;
  if (e?.name === "ZodError" && Array.isArray(e.issues))
    return (
      "Invalid tool input: " +
      e.issues
        .slice(0, 5)
        .map((i: any) => (i.path?.join(".") || "input") + " " + i.message)
        .join("; ") +
      ". Fix the arguments and call again."
    );
  if (e?.status)
    return (
      "Provider returned HTTP " +
      Number(e.status) +
      "." +
      detail(e) +
      " Check the key, model, quota and request."
    );
  return "Operation failed. Check connection, permissions and input. Check billing before retrying.";
}
export function forget(row: { id: string }) {
  const n = db.log.findIndex((r) => r.id === row.id);
  if (n >= 0) db.log.splice(n, 1);
  persist();
}
export const root = join(
  process.env.PASEO_HOME || join(homedir(), ".paseo"),
  "plugin-data",
  "paseo-constellation",
);
mkdirSync(root, { recursive: true, mode: 0o700 });
export function load<T>(name: string, fallback: T): T {
  const p = join(root, name);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : fallback;
}
export function save(name: string, data: unknown) {
  const tmp = join(root, randomUUID());
  writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flag: "wx" });
  renameSync(tmp, join(root, name));
}
type Db = {
  rules: Record<string, Settings>;
  memory: Record<string, string>;
  log: (Usage & Scope)[];
};
const db = load<Db>("state.json", { rules: {}, memory: {}, log: [] });
for (const row of db.log) if (row.status === "sent") row.status = "uncertain";
const persist = () => save("state.json", db);
let keys: Record<string, string> = {},
  vault = load<any>("keys.json", null),
  master: Buffer | undefined;
function encrypt() {
  if (!master) return;
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", master, iv);
  const next = {
    version: 1,
    salt: vault.salt,
    iv: iv.toString("hex"),
    payload: Buffer.concat([
      c.update(JSON.stringify(keys)),
      c.final(),
    ]).toString("base64"),
    tag: c.getAuthTag().toString("hex"),
  };
  save("keys.json", next);
  vault = next;
}
export function unlock(pass: string) {
  if (master || pass.length < 12)
    throw new Safe("Use at least 12 characters, or lock the vault first.");
  const salt = vault?.salt ?? randomBytes(16).toString("hex");
  const k = scryptSync(pass, salt, 32, {
    N: 131072,
    maxmem: 256 * 1024 * 1024,
  });
  if (vault) {
    try {
      const d = createDecipheriv(
        "aes-256-gcm",
        k,
        Buffer.from(vault.iv, "hex"),
      );
      d.setAuthTag(Buffer.from(vault.tag, "hex"));
      keys = JSON.parse(
        Buffer.concat([
          d.update(Buffer.from(vault.payload, "base64")),
          d.final(),
        ]).toString(),
      );
    } catch {
      k.fill(0);
      throw new Safe("Cannot unlock this vault. Check your passphrase.");
    }
  } else {
    if (existsSync(join(root, "keys.json")))
      throw new Safe("Vault changed. Reload the plugin.");
    vault = { salt };
    master = k;
    try {
      encrypt();
    } catch (e) {
      vault = null;
      master = undefined;
      k.fill(0);
      throw e;
    }
  }
  master = k;
}
export function lock() {
  keys = {};
  master?.fill(0);
  master = undefined;
}
export const id = (s: Scope) =>
  s.chat ? "chat:" + s.chat : s.workspace ? "workspace:" + s.workspace : "host";
const levels = (s: Scope) => [
  ...(s.chat ? [id(s)] : []),
  ...(s.workspace ? [id({ workspace: s.workspace })] : []),
  "host",
];
const slot = (s: Scope, v: Vendor) => id(s) + ":" + v;
export function configure(
  s: Scope,
  v: Vendor,
  config?: Settings,
  key?: string,
  temporary = false,
) {
  if (v === "aws" && key)
    throw new Safe("AWS credentials are read only from the host file.");
  if (key && !master && !temporary)
    throw new Safe("Create or unlock the vault before saving a key.");
  if (vault && !master) throw new Safe("Unlock the vault first.");
  const k = slot(s, v),
    oldKeys = { ...keys },
    oldRules = { ...db.rules };
  if (config) {
    db.rules[k] = config;
    if (key) keys[k] = key;
  } else {
    delete db.rules[k];
    delete keys[k];
  }
  try {
    persist();
    encrypt();
  } catch (e) {
    keys = oldKeys;
    db.rules = oldRules;
    persist();
    throw e;
  }
}
const env = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  xai: "XAI_API_KEY",
  gemini: "GEMINI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};
export function route(s: Scope, v: Vendor, pick?: string) {
  const list = levels(s).map((l) => l + ":" + v);
  const config: Settings = { model: defaults[v], image: images[v] };
  for (const key of list.slice().reverse()) {
    const rule = db.rules[key];
    if (rule?.model && rule.model !== config.model) {
      delete config.read;
      delete config.price;
      delete config.out;
    }
    if (rule)
      Object.assign(
        config,
        Object.fromEntries(
          Object.entries(rule).filter(([, val]) => val !== undefined),
        ),
      );
  }
  if (claudeVendor(v) && pick && pick !== config.model) {
    config.model = pick;
    delete config.read;
    delete config.price;
    delete config.out;
  }
  const known = claudeVendor(v)
    ? claudeModels.find((m) => m.id === config.model)
    : undefined;
  if (known) {
    config.price ??= known.price;
    config.out ??= known.out;
    config.read ??= known.read;
  }
  if (list.some((k) => db.rules[k]?.disabled)) config.disabled = true;
  const k = list.find((k) => keys[k]);
  const shared = !k && network().link?.active;
  const file = v === "aws" && !shared && hasAwsFile();
  const secret =
    v === "aws"
      ? shared
        ? sharedKey
        : file
          ? "aws-file"
          : undefined
      : k
        ? keys[k]
        : shared
          ? sharedKey
          : process.env[env[v]];
  const locked = vault && !master;
  return {
    config,
    secret: config.disabled || locked ? undefined : secret,
    label: locked
      ? "locked"
      : config.disabled
        ? "disabled"
        : file
          ? db.rules["host:aws"]?.shareAws
            ? "host"
            : "local file"
          : k
            ? k.split(":")[0]
            : shared
              ? "shared"
              : secret
                ? "environment"
                : "missing",
  };
}
function match(s: Scope, r: Scope) {
  return (
    (!s.chat || s.chat === r.chat) &&
    (!s.workspace || s.workspace === r.workspace)
  );
}
const count = (s: Scope, v: Vendor) =>
  db.log.filter(
    (r) => match(s, r) && r.vendor === v && r.at > Date.now() - 86400000,
  ).length;
export function reserve(s: Scope, v: Vendor, model: string, action: string) {
  const { config, secret, label } = route(s, v, model);
  if (label === "locked")
    throw new Safe(
      "Vault locked. Open Constellation on this host and unlock with your vault passphrase. On iPhone, you can use Password AutoFill.",
    );
  if (!secret)
    throw new Safe(
      v + " key " + label + ". Open Constellation to configure it.",
    );
  for (const level of [
    {},
    ...(s.workspace ? [{ workspace: s.workspace }] : []),
    ...(s.chat ? [{ chat: s.chat }] : []),
  ]) {
    const { limit, budget } = db.rules[slot(level, v)] ?? {};
    if (budget !== undefined) {
      const rows = db.log.filter(
        (r) =>
          match(level, r) && r.vendor === v && r.at > Date.now() - 86400000,
      );
      if (
        !["ask", "chat", "chat off", "chat 5m", "chat 1h"].includes(action) ||
        config.model !== model ||
        !config.price ||
        !config.out ||
        config.read == null
      )
        throw new Safe(
          "USD stop requires the configured chat model and all token prices. Other actions are blocked.",
        );
      if (
        rows.some((r) => r.status !== "done" || r.usd == null) ||
        rows.reduce((n, r) => n + (r.usd ?? 0), 0) >= budget
      )
        throw new Safe(
          "USD stop reached, or an earlier charge is unknown or in progress.",
        );
    }
    if (limit !== undefined && count(level, v) >= limit)
      throw new Safe(
        "24-hour request limit reached at " +
          id(level).split(":")[0] +
          " level.",
      );
  }
  const row: Usage & Scope = {
    ...s,
    id: randomUUID(),
    at: Date.now(),
    vendor: v,
    model,
    action,
    status: "sent",
    input: 0,
    output: 0,
    hit: 0,
    write: 0,
  };
  db.log.push(row);
  persist();
  return {
    secret,
    row,
    finish(status: string, patch: Partial<Usage> = {}) {
      Object.assign(row, patch, { status });
      if (
        patch.advisorTokens === undefined &&
        config.model === model &&
        config.price != null &&
        config.out != null &&
        (row.input || row.output) &&
        (!row.hit || config.read != null)
      ) {
        const read = config.read ?? 0;
        const write =
          row.write * config.price * (action === "chat 1h" ? 2 : 1.25);
        row.usd =
          (row.input * config.price +
            write +
            row.hit * read +
            row.output * config.out) /
          1e6;
        row.saving =
          ((row.hit + row.write) * config.price - write - row.hit * read) / 1e6;
      }
      persist();
    },
  };
}
export function memory(s: Scope, text?: string) {
  if (text !== undefined) {
    db.memory[id(s)] = text;
    persist();
  }
  return db.memory[id(s)] ?? "";
}
export const instructions = (s: Scope) =>
  levels(s)
    .reverse()
    .map((k) => db.memory[k])
    .filter(Boolean)
    .join("\n");
const waits = new Map<
  string,
  { scope: Scope; detail: string; done: (ok: boolean) => void }
>();
export function approval(scope: Scope, detail: string, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<boolean>((resolve) => {
    const k = randomUUID();
    const stop = () => done(false);
    const timer = setTimeout(stop, 240000);
    function done(ok: boolean) {
      waits.delete(k);
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      resolve(ok);
    }
    waits.set(k, { scope, detail, done });
    signal.addEventListener("abort", stop, { once: true });
  });
}
export function decide(s: Scope, k: string, ok: boolean) {
  const w = waits.get(k);
  if (w && id(s) === id(w.scope)) w.done(ok);
}
export function snapshot(s: Scope, note = ""): Snapshot {
  return {
    note,
    vault: master ? "open" : vault ? "locked" : "none",
    memory: memory(s),
    rows: vendors.map((v) => {
      const r = route(s, v);
      return {
        vendor: v,
        key: r.label,
        local: !!keys[slot(s, v)],
        config: db.rules[slot(s, v)] ?? {},
        effective: r.config,
        count: count(s, v),
      };
    }),
    usage: db.log
      .filter((r) => match(s, r))
      .slice(-100)
      .reverse()
      .map(({ workspace, chat, ...r }) => r),
    pending: [...waits]
      .filter(([, w]) => id(s) === id(w.scope))
      .map(([id, w]) => ({ id, detail: w.detail })),
  };
}
