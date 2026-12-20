import { advancedSelects, advancedToggles } from "../shared/advanced";
import { options as advancedOptions } from "./advanced";
import {
  efforts,
  cacheChoices,
  modes,
  extras,
} from "../shared/claude-settings";
import {
  negotiateProviderCapabilities,
  type ProviderRegistration,
  type ProviderEvent,
  type ProviderConfigState,
  type ProviderTimelineItem,
  type ProviderToolCallDetail,
  type ProviderSessionConfig,
} from "@getpaseo/plugin/server/provider";
import { randomUUID } from "node:crypto";
import {
  vendor,
  vendors,
  names,
  claudeModels,
  type Scope,
  type Vendor,
} from "../shared/api";
import { turn, type Frame } from "./engine";
import { load, save, message, Safe, route } from "./state";
const anthropicModels = claudeModels.flatMap((m) =>
  (["anthropic", "aws"] as const).map((vendor) => ({
    id: vendor === "aws" ? "aws:" + m.id : m.id,
    label: (vendor === "aws" ? "AWS · " : "Anthropic API · ") + m.label,
    contextWindowMaxTokens: 1000000,
    metadata: { vendor },
    thinkingOptions: [],
  })),
);
const models = [
  ...anthropicModels,
  ...vendors
    .filter((id) => id !== "anthropic" && id !== "aws")
    .map((id) => ({ id, label: names[id], metadata: { vendor: id } })),
];
type RecordData = {
  items: ProviderTimelineItem[];
  frames: Partial<Record<Vendor, Frame[]>>;
  seen: string[];
};
type Session = {
  cfg: ProviderSessionConfig;
  scope: Scope;
  file: string;
  data: RecordData;
  abort?: AbortController;
  waits: Map<string, (ok: boolean) => void>;
};
const isClaude = (m?: string) => anthropicModels.some((x) => x.id === m);
// Older sessions may have only Paseo's thinkingOption. The explicit
// composer selection wins, including an intentional reset to Default.
function effortOf(a: Session) {
  const value = a.cfg.providerOptions?.effort ?? a.cfg.thinkingOption;
  return efforts.find((e) => e.value === value)?.value ?? "default";
}
function config(a: Session): ProviderConfigState {
  const opts = a.cfg.providerOptions ?? {};
  return {
    models,
    modes,
    model: a.cfg.model ?? "claude-sonnet-5-5",
    mode: a.cfg.mode ?? "chat",
    thinkingOptions: [],
    providerOptions: {
      ...advancedOptions(opts),
      cache: cacheChoices.find((c) => c.value === opts.cache)?.value ?? "5m",
      effort: effortOf(a),
      web: opts.web === true,
      filesApi: opts.filesApi === true,
      advisor: opts.advisor === true,
      autoCompact: opts.autoCompact === true,
    },
    controls: !isClaude(a.cfg.model ?? "claude-sonnet-5-5")
      ? []
      : [
          ...Object.entries(advancedToggles)
            .filter(
              ([key]) => key !== "fast" || !a.cfg.model?.startsWith("aws:"),
            )
            .map(([key, info]) => ({
              type: "toggle" as const,
              key,
              icon: "Settings",
              ...info,
            })),
          ...advancedSelects.map((info) => ({
            type: "select" as const,
            icon: "Settings",
            ...info,
          })),
          {
            type: "select",
            key: "effort",
            label: "Claude effort",
            icon: "Brain",
            defaultValue: "default",
            description:
              "How much reasoning Claude uses. Higher levels can cost more.",
            choices: efforts,
          },
          {
            type: "select",
            key: "cache",
            label: "Reuse repeated input",
            icon: "Clock",
            defaultValue: "5m",
            description:
              "Cache repeated input to reduce the cost of follow-up messages.",
            choices: cacheChoices,
          },
          ...(a.cfg.model?.startsWith("aws:")
            ? []
            : [
                {
                  type: "toggle" as const,
                  key: "filesApi",
                  icon: "FileText",
                  ...extras.filesApi,
                },
              ]),
          { type: "toggle", key: "advisor", icon: "Brain", ...extras.advisor },
          {
            type: "toggle",
            key: "autoCompact",
            icon: "Archive",
            ...extras.autoCompact,
          },
          { type: "toggle", key: "web", icon: "Globe", ...extras.web },
        ],
  };
}
export function provider(): ProviderRegistration {
  return {
    id: "constellation",
    label: "Constellation",
    icon: "icon.svg",
    description: "Direct model APIs. Set keys in the Constellation panel.",
    async status() {
      return { available: true };
    },
    async connect(req) {
      const capabilities = negotiateProviderCapabilities(req.capabilities, [
        "prompt.message",
        "prompt.image",
        "prompt.output_schema",
        "prompt.command",
        "session.configure",
        "session.persistence",
        "permission",
      ]);
      const listeners = new Set<(e: ProviderEvent) => void>(),
        sessions = new Map<string, Session>();
      const emit = (e: ProviderEvent) => {
        for (const l of listeners) l(e);
      };
      return {
        version: 1,
        capabilities,
        onEvent(l) {
          listeners.add(l);
          return () => {
            listeners.delete(l);
          };
        },
        async close() {
          for (const a of sessions.values()) a.abort?.abort();
          sessions.clear();
          listeners.clear();
        },
        async send(i) {
          if (i.type === "catalog") {
            emit({
              type: "catalog",
              requestId: i.requestId,
              catalog: {
                models,
                modes,
                defaultModel: "claude-sonnet-5-5",
                defaultMode: "chat",
              },
            });
            return;
          }
          if (!("sessionId" in i)) return;
          const sessionId = i.sessionId;
          if (i.type === "session.open") {
            const id = i.persistence?.data ?? randomUUID();
            if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id))
              throw new Safe("Invalid session identifier.");
            const file = id + ".json",
              env = i.config.env;
            const a: Session = {
              cfg: i.config,
              file,
              scope: {
                chat: env.CONSTELLATION_CHAT || sessionId,
                workspace: env.CONSTELLATION_WORKSPACE || undefined,
              },
              data: load<RecordData>(file, { items: [], frames: {}, seen: [] }),
              waits: new Map(),
            };
            sessions.set(sessionId, a);
            emit({
              type: "session.opened",
              requestId: i.requestId,
              sessionId,
              cwd: a.cfg.cwd,
              restoration: "core",
              capabilities,
              persistence: { version: 1, data: id },
            });
            emit({ type: "session.config", sessionId, config: config(a) });
            emit({
              type: "session.commands",
              sessionId,
              commands: [
                {
                  name: "compact",
                  description:
                    "Summarize current model history with one API call",
                },
                {
                  name: "forget",
                  description: "Clear context for this provider in this chat",
                },
              ],
            });
            if (i.history === "replay")
              for (const item of a.data.items)
                emit({ type: "timeline.item", sessionId, item });
            emit({ type: "session.ready", sessionId, requestId: i.requestId });
            return;
          }
          const a = sessions.get(sessionId);
          if (!a) throw new Safe("Session closed.");
          const persist = () => {
            if (a.cfg.persist) save(a.file, a.data);
          };
          if (i.type === "session.permission") {
            a.waits.get(i.permissionId)?.(
              i.response.behavior === "allow" && !i.response.updatedInput,
            );
            return;
          }
          if (i.type === "session.prompt") {
            const p = i.prompt,
              clientMessageId = p.clientMessageId;
            function fail(error: string) {
              emit({
                type: "session.prompt_result",
                sessionId,
                clientMessageId,
                result: { type: "failed", error: { message: error } },
              });
            }
            if (a.abort || a.data.seen.includes(clientMessageId))
              return fail("Busy or previously submitted.");
            const cfg = config(a),
              v: Vendor = isClaude(cfg.model)
                ? cfg.model?.startsWith("aws:")
                  ? "aws"
                  : "anthropic"
                : vendor.parse(cfg.model);
            if (p.input.type === "command" && p.input.name === "forget") {
              delete a.data.frames[v];
              persist();
              emit({
                type: "session.prompt_result",
                sessionId,
                clientMessageId,
                result: { type: "completed" },
              });
              return;
            }
            const compact =
              p.input.type === "command" && p.input.name === "compact";
            if (!compact && p.input.type === "command")
              return fail("Unknown command.");
            if (p.outputSchema && !["anthropic", "aws", "openai"].includes(v))
              return fail("Structured output requires Claude or OpenAI.");
            const parts = p.input.type === "message" ? p.input.content : [];
            if (
              parts.some(
                (x) =>
                  x.type !== "text" &&
                  !(
                    (v === "anthropic" || v === "aws") &&
                    x.type === "image" &&
                    /^image\/(png|jpeg|webp|gif)$/.test(x.mimeType)
                  ),
              )
            )
              return fail(
                "Use text or a Claude image attachment. Other files can be inspected with approval.",
              );
            const text = compact
              ? "Summarize goals, decisions, remaining work and file references for continued work."
              : parts
                  .map((x) => (x.type === "text" ? x.text : "[image]"))
                  .join("\n");
            const input = parts.some((x) => x.type === "image")
              ? parts.map((x) =>
                  x.type === "image"
                    ? {
                        type: "image",
                        source: {
                          type: "base64",
                          data: x.data,
                          media_type: x.mimeType,
                        },
                      }
                    : { type: "text", text: x.type === "text" ? x.text : "" },
                )
              : text;
            const turnId = randomUUID(),
              abort = new AbortController(),
              signal = abort.signal;
            a.abort = abort;
            const push = (item: ProviderTimelineItem) => {
              const n = a.data.items.findIndex((x) => x.id === item.id);
              if (n < 0) a.data.items.push(item);
              else a.data.items[n] = item;
              emit({ type: "timeline.item", sessionId, item });
            };
            a.data.seen.push(clientMessageId);
            push({
              type: "user_message",
              id: randomUUID(),
              clientMessageId,
              text,
            });
            persist();
            emit({
              type: "session.prompt_result",
              sessionId,
              clientMessageId,
              result: { type: "turn", turnId },
            });
            emit({ type: "session.turn", sessionId, turnId, state: "started" });
            const options = cfg.providerOptions ?? {};
            let inputTotal = 0,
              costTotal = 0,
              outputTotal = 0,
              hitTotal = 0;
            const show = (id: string, text: string) =>
              push({ id, text, type: "assistant_message" });
            const reason = (id: string, text: string) =>
              push({ id, text, type: "reasoning" });
            const tool = (
              callId: string,
              name: string,
              input: any,
              status: "running" | "completed" | "failed",
              output?: string,
            ) => {
              const arg = (k: string) =>
                typeof input?.[k] === "string" ? input[k] : "";
              const detail: ProviderToolCallDetail =
                name === "str_replace_based_edit_tool"
                  ? arg("command") === "view"
                    ? { type: "read", filePath: arg("path"), content: output }
                    : arg("command") === "create"
                      ? {
                          type: "write",
                          filePath: arg("path"),
                          content: arg("file_text"),
                        }
                      : {
                          type: "edit",
                          filePath: arg("path"),
                          oldString: arg("old_str"),
                          newString: arg("insert_text") || arg("new_str"),
                        }
                  : name === "terminal" || name === "bash"
                    ? {
                        type: "shell",
                        command: arg("command"),
                        cwd: a.cfg.cwd,
                        output,
                      }
                    : name === "replace" && arg("before")
                      ? {
                          type: "edit",
                          filePath: arg("file"),
                          oldString: arg("before"),
                          newString: arg("after"),
                        }
                      : name === "replace"
                        ? {
                            type: "write",
                            filePath: arg("file"),
                            content: arg("after"),
                          }
                        : name === "inspect"
                          ? {
                              type: "read",
                              filePath: arg("file"),
                              content: output,
                            }
                          : { type: "plain_text", label: name, text: output };
              push({
                type: "tool_call",
                id: "tool:" + callId,
                callId,
                name,
                detail,
                ...(status === "failed"
                  ? { status, error: output ?? "failed" }
                  : { status, error: null }),
              });
            };
            const approve = async (name: string, detail: string) => {
              if (signal.aborted || !capabilities.includes("permission"))
                return false;
              return new Promise<boolean>((resolve) => {
                const permissionId = randomUUID();
                const stop = () => done(false),
                  timer = setTimeout(stop, 240000);
                function done(ok: boolean) {
                  clearTimeout(timer);
                  signal.removeEventListener("abort", stop);
                  a!.waits.delete(permissionId);
                  emit({
                    type: "session.permission_resolved",
                    permissionId,
                    sessionId,
                  });
                  resolve(ok);
                }
                signal.addEventListener("abort", stop, { once: true });
                a.waits.set(permissionId, done);
                emit({
                  type: "session.permission",
                  sessionId,
                  request: {
                    id: permissionId,
                    name,
                    kind: "tool",
                    title: "Approve " + name + " once?",
                    description: detail,
                    input: { details: detail },
                  },
                });
              });
            };
            const compactId = randomUUID();
            if (compact)
              push({
                type: "compaction",
                id: compactId,
                status: "loading",
                trigger: "manual",
              });
            void (async () => {
              try {
                const r = await turn(
                  {
                    servers: a.cfg.mcpServers,
                    schema: p.outputSchema,
                    s: a.scope,
                    cwd: a.cfg.cwd,
                    model: v,
                    pick: isClaude(cfg.model)
                      ? cfg.model?.replace(/^aws:/, "")
                      : undefined,
                    mode: cfg.mode!,
                    system: a.cfg.systemPrompt ?? "",
                    cache: String(options.cache ?? "5m"),
                    effort: String(options.effort ?? "default"),
                    web: options.web === true,
                    filesApi: options.filesApi === true,
                    advanced: advancedOptions(options),
                    advisor: options.advisor === true,
                    autoCompact: options.autoCompact === true,
                    signal,
                    approved: new Set<string>(),
                    show,
                    reason,
                    tool,
                    approve,
                    usage: (
                      inputTokens,
                      outputTokens,
                      cachedInputTokens,
                      usd,
                      context,
                    ) => {
                      inputTotal += inputTokens;
                      outputTotal += outputTokens;
                      hitTotal += cachedInputTokens;
                      if (usd != null) costTotal += usd;
                      const known = isClaude(cfg.model);
                      emit({
                        type: "session.usage",
                        sessionId,
                        turnId,
                        usage: {
                          inputTokens,
                          outputTokens,
                          cachedInputTokens,
                          ...(costTotal ? { totalCostUsd: costTotal } : {}),
                          ...(known
                            ? {
                                contextWindowMaxTokens: 1000000,
                                contextWindowUsedTokens:
                                  context ??
                                  inputTokens +
                                    cachedInputTokens +
                                    outputTokens,
                              }
                            : {}),
                        },
                      });
                    },
                    keep: (frames) => {
                      a.data.frames[v] = frames;
                      persist();
                    },
                    compaction: (status, trigger) =>
                      push({
                        type: "compaction",
                        id: randomUUID(),
                        status,
                        trigger,
                      }),
                  },
                  a.data.frames[v] ?? [],
                  input,
                  compact,
                );
                signal.throwIfAborted();
                if (compact)
                  push({
                    type: "compaction",
                    id: compactId,
                    status: "completed",
                    trigger: "manual",
                  });
                a.data.frames[v] = r.history;
                persist();
                emit({
                  type: "session.turn",
                  sessionId,
                  turnId,
                  state: "completed",
                  metrics: [
                    { label: "Input", value: String(inputTotal) },
                    { label: "Output", value: String(outputTotal) },
                    { label: "Cache read", value: String(hitTotal) },
                  ],
                });
              } catch (e) {
                if (compact)
                  push({
                    type: "compaction",
                    id: compactId,
                    status: "completed",
                    trigger: "manual",
                  });
                const error = {
                  message: signal.aborted
                    ? "Canceled. Reconcile any submitted actions before retrying."
                    : message(e),
                };
                if (!signal.aborted)
                  push({
                    type: "error",
                    id: randomUUID(),
                    message: error.message,
                  });
                emit({
                  type: "session.turn",
                  sessionId,
                  turnId,
                  state: signal.aborted ? "canceled" : "failed",
                  error,
                });
              } finally {
                a.abort = undefined;
                persist();
              }
            })();
            return;
          }
          if (i.type === "session.configure") {
            if (
              a.abort &&
              (i.changes.model !== undefined || i.changes.mode !== undefined)
            ) {
              emit({
                type: "request.failed",
                requestId: i.requestId,
                error: { message: "Wait for the active turn." },
              });
              return;
            }
            const patch = i.changes;
            if (patch.model && !isClaude(patch.model))
              vendor.parse(patch.model);
            const effort =
              patch.providerOptions?.effort !== undefined
                ? patch.providerOptions.effort
                : patch.thinkingOption;
            if (effort != null && !efforts.some((x) => x.value === effort)) {
              emit({
                type: "request.failed",
                requestId: i.requestId,
                error: { message: "Choose a listed Claude effort level." },
              });
              return;
            }
            try {
              advancedOptions({
                ...a.cfg.providerOptions,
                ...patch.providerOptions,
              });
            } catch {
              emit({
                type: "request.failed",
                requestId: i.requestId,
                error: { message: "Choose a listed advanced setting." },
              });
              return;
            }
            a.cfg = {
              ...a.cfg,
              thinkingOption: undefined,
              model:
                patch.model === null ? undefined : (patch.model ?? a.cfg.model),
              mode:
                patch.mode === null ? undefined : (patch.mode ?? a.cfg.mode),
              providerOptions: {
                ...a.cfg.providerOptions,
                ...patch.providerOptions,
                effort:
                  effort === undefined ? effortOf(a) : (effort ?? "default"),
              },
            };
            emit({ type: "session.config", sessionId, config: config(a) });
          }
          if (i.type === "session.interrupt" || i.type === "session.close")
            a.abort?.abort();
          if (i.type === "session.close") {
            sessions.delete(sessionId);
            emit({ type: "session.closed", sessionId });
          }
          if ("requestId" in i)
            emit({ type: "request.completed", requestId: i.requestId });
        },
      };
    },
  };
}
