import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ProviderEventSchema,
  PROVIDER_CAPABILITIES,
} from "@getpaseo/plugin/server/provider";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "constellation-"));
process.env.PASEO_HOME = tmp;
const scope = { workspace: "sample-work", chat: "chat1" };
const orig = globalThis.fetch;
const state = import("../server/state");
const files = import("../server/files");
const services = import("../server/services");
const engine = import("../server/engine");
const abort = new AbortController();
const signal = abort.signal;
test.after(() => {
  globalThis.fetch = orig;
  fs.rmSync(tmp, { recursive: true, force: true });
});
test("one host key, workspace and chat inheritance, separate providers, removal and blocking", async () => {
  const { route, configure, snapshot } = await state;
  assert.throws(() => configure({}, "anthropic", {}, "dummy-key-A"));
  configure(
    {},
    "anthropic",
    { price: 3, out: 15, read: 0.3 },
    "dummy-key-A",
    true,
  );
  configure({}, "openai", {}, "dummy-key-B", true);
  assert.equal(route(scope, "anthropic").secret, "dummy-key-A");
  configure(
    { workspace: scope.workspace },
    "anthropic",
    {},
    "dummy-work",
    true,
  );
  configure(scope, "anthropic", {}, "dummy-chat", true);
  assert.equal(route(scope, "anthropic").secret, "dummy-chat");
  assert.equal(
    route({ ...scope, chat: "chat2" }, "anthropic").secret,
    "dummy-work",
  );
  assert.equal(route(scope, "openai").secret, "dummy-key-B");
  assert.ok(!JSON.stringify(snapshot(scope)).includes("dummy"));
  configure(scope, "anthropic", { disabled: true });
  assert.equal(route(scope, "anthropic").secret, undefined);
  configure(scope, "anthropic");
  configure({ workspace: scope.workspace }, "anthropic");
  assert.equal(route(scope, "anthropic").secret, "dummy-key-A");
});
test("encrypted persistence and locking", async () => {
  const { route, unlock, lock, root, reserve } = await state;
  unlock("test only phrase");
  assert.ok(
    !fs.readFileSync(path.join(root, "keys.json"), "utf8").includes("dummy"),
  );
  lock();
  assert.equal(route(scope, "anthropic").secret, undefined);
  assert.throws(
    () => reserve(scope, "anthropic", "model", "chat"),
    /Vault locked.*passphrase/,
  );
  assert.throws(() => unlock("incorrect phrase"));
  unlock("test only phrase");
  assert.equal(route(scope, "anthropic").secret, "dummy-key-A");
});
test("request cap applies across overrides and uncertain requests", async () => {
  const { configure, reserve } = await state;
  configure({}, "gemini", { limit: 1 }, "dummy-g");
  configure(scope, "gemini", { limit: 2 }, "dummy-override");
  reserve(scope, "gemini", "g", "chat").finish("uncertain");
  assert.throws(() => reserve(scope, "gemini", "g", "chat"));
  configure({}, "gemini", {});
});
test("workspace restrictions and exact replacement", async () => {
  const { read, edit, inspect } = await files;
  edit(tmp, "alpha", "", "hello");
  assert.throws(() => edit(tmp, "alpha", "", "bad"));
  edit(tmp, "alpha", "hello", "world");
  assert.match(inspect(tmp, "alpha"), /world/);
  fs.symlinkSync(path.join(tmp, "alpha"), path.join(tmp, "link"));
  for (const f of [
    "../alpha",
    "/etc/passwd",
    "link",
    ".env",
    "plugin-data/paseo-constellation/keys.json",
  ])
    assert.throws(() => read(tmp, f));
});
test("inspect pages with line numbers, lists dotfiles and search finds matches", async () => {
  const { inspect, search, edit } = await files;
  fs.writeFileSync(
    path.join(tmp, "long.txt"),
    Array.from({ length: 50 }, (_, i) => "line" + (i + 1)).join("\n"),
  );
  const page = inspect(tmp, "long.txt", 41, 5);
  assert.match(page, /Lines 41-45 of 50/);
  assert.match(page, /\n41\tline41/);
  assert.match(page, /offset 46/);
  fs.mkdirSync(path.join(tmp, ".github"), { recursive: true });
  assert.match(inspect(tmp, "."), /\.github\//);
  assert.doesNotMatch(inspect(tmp, "."), /\.env/);
  assert.match(
    search(tmp, "line4[0-1]$", ".", "*.txt"),
    /long\.txt:40: line40/,
  );
  assert.equal(search(tmp, "zzzz-no-match"), "No matches.");
  edit(tmp, "fresh.txt", "", "x");
  assert.equal(fs.statSync(path.join(tmp, "fresh.txt")).mode & 0o777, 0o644);
});
test("tool schema errors and vendor errors are readable to the model", async () => {
  const { message } = await state;
  const { z } = await import("zod");
  const bad: any = z.object({ file: z.string() }).safeParse({}).error;
  assert.match(message(bad), /Invalid tool input: file/);
  assert.match(
    message({ status: 400, detail: "model: not found" }),
    /HTTP 400\. model: not found/,
  );
  assert.doesNotMatch(
    message({
      status: 401,
      detail: "bad key sk-ant-EXAMPLE-NOT-A-REAL-KEY",
    }),
    /EXAMPLE-NOT-A-REAL-KEY/,
  );
});
test("compacting an empty chat makes no API call", async () => {
  const { turn } = await engine;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return stream();
  }) as any;
  const r = await turn(ctx, [], "x", true);
  assert.equal(calls, 0);
  assert.equal(r.history.length, 0);
});
test("approvals fail closed on cancellation and cannot cross chats", async () => {
  const { approval, snapshot, decide } = await state;
  const ac = new AbortController();
  const w = approval(scope, "test", ac.signal),
    id = snapshot(scope).pending[0].id;
  decide({ chat: "other" }, id, true);
  assert.equal(snapshot(scope).pending.length, 1);
  ac.abort();
  assert.equal(await w, false);
  assert.equal(snapshot(scope).pending.length, 0);
});
import { stream } from "./stream";
const ctx = {
  s: scope,
  cwd: tmp,
  model: "anthropic" as const,
  mode: "chat",
  system: "",
  cache: "5m",
  effort: "default",
  web: false,
  signal,
  show: () => {},
  reason: () => {},
  tool: () => {},
  approve: async () => false,
  usage: () => {},
};
test("Claude stream, cache controls and usage", async () => {
  const { turn } = await engine;
  let sent: any;
  globalThis.fetch = (async (url: any, opts: any) => {
    sent = {
      url: String(url),
      body: JSON.parse(opts.body),
      key: new Headers(opts.headers).get("authorization"),
    };
    return stream();
  }) as any;
  assert.equal((await turn(ctx, [], "hi")).response, "hello");
  assert.equal(sent.key, "Bearer dummy-key-A");
  assert.equal(sent.body.cache_control.ttl, "5m");
  assert.match(sent.url, /api.anthropic.com/);
  const last = (await state).snapshot(scope).usage[0];
  assert.equal(last.hit, 5000);
  assert.equal(last.saving, 0.0135);
});
test("Claude picked model gets summarized thinking, effort, big token cap and built-in price", async () => {
  const { turn } = await engine;
  let sent: any;
  globalThis.fetch = (async (_url: any, opts: any) => {
    sent = JSON.parse(opts.body);
    return stream();
  }) as any;
  await turn({ ...ctx, pick: "claude-opus-5-5", effort: "xhigh" }, [], "hi");
  assert.equal(sent.model, "claude-opus-5-5");
  assert.deepEqual(sent.thinking, { type: "adaptive", display: "summarized" });
  assert.equal(sent.output_config.effort, "xhigh");
  assert.equal(sent.max_tokens, 64000);
  const last = (await state).snapshot(scope).usage[0];
  assert.equal(last.model, "claude-opus-5-5");
  assert.notEqual(last.usd, undefined);
});
test("Claude streamed iterations, mixed cache TTL and server tool billing", async () => {
  const { turn } = await engine;
  let sent: any;
  globalThis.fetch = (async (_url: any, o: any) => {
    sent = JSON.parse(o.body);
    return stream({
      cache_creation_input_tokens: 100,
      cache_creation: {
        ephemeral_1h_input_tokens: 40,
        ephemeral_5m_input_tokens: 60,
      },
      server_tool_use: { web_search_requests: 1 },
      iterations: [
        { type: "compaction", input_tokens: 100, output_tokens: 20 },
        {
          type: "advisor_message",
          model: "claude-opus-5-5",
          input_tokens: 1000,
          output_tokens: 100,
        },
        { type: "message", input_tokens: 48, output_tokens: 3 },
      ],
    });
  }) as any;
  await turn(
    {
      ...ctx,
      mode: "build",
      pick: "claude-opus-5-5",
      advisor: true,
      autoCompact: true,
      web: true,
    },
    [],
    "test",
  );
  assert.ok(sent.tools.some((t: any) => t.type === "text_editor_20250728"));
  assert.ok(sent.tools.some((t: any) => t.name === "advisor"));
  const row = (await state).snapshot(scope).usage[0];
  assert.equal(row.advisorTokens, 1100);
  assert.equal(row.writeHour, 40);
  assert.equal(row.input, 1148);
  assert.equal(row.output, 123);
  assert.equal(
    row.usd,
    (1148 * 4 + 123 * 20 + 5000 * 0.2 + 40 * 8 + 60 * 5) / 1e6 + 0.01,
  );
});
test("streamed editor insertion is approved once and round-trips to Claude", async () => {
  const { turn } = await engine;
  const target = path.join(tmp, "insert-demo");
  fs.writeFileSync(target, "second");
  const statuses: string[] = [];
  let approvals = 0;
  const requests: any[] = [];
  globalThis.fetch = (async (_url: any, o: any) => {
    requests.push(JSON.parse(o.body));
    if (requests.length === 1)
      return stream(
        {},
        {
          name: "str_replace_based_edit_tool",
          input: {
            command: "insert",
            path: "insert-demo",
            insert_line: 0,
            insert_text: "first",
          },
        },
      );
    return stream();
  }) as any;
  const result = await turn(
    {
      ...ctx,
      mode: "build",
      approve: async () => {
        approvals++;
        return true;
      },
      tool: (_id, _name, _input, status) => {
        statuses.push(status);
      },
    },
    [],
    "insert a line",
  );
  assert.equal(result.response, "hello");
  assert.equal(approvals, 1);
  assert.deepEqual(statuses, ["running", "completed"]);
  assert.equal(requests[1].messages.at(-1).content[0].tool_use_id, "toolu_1");
  assert.equal(fs.readFileSync(target, "utf8"), "first\nsecond");
});
test("OpenAI image request stores local bytes and keeps key isolated", async () => {
  const { service } = await services;
  let sent: any;
  globalThis.fetch = (async (url: any, o: any) => {
    sent = { url, headers: o.headers };
    return Response.json({
      data: [
        {
          b64_json:
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
        },
      ],
    });
  }) as any;
  const reply = await service(
    scope,
    tmp,
    { provider: "openai", action: "image", prompt: "test" },
    signal,
  );
  assert.match(reply, /\.png$/);
  assert.ok(fs.existsSync(path.join(tmp, reply.slice(6))));
  assert.equal(sent.headers.authorization, "Bearer dummy-key-B");
  assert.equal(sent.url, "https://api.openai.com/v1/images/generations");
});
test("direct provider emits valid Paseo events and replays without billing", async () => {
  const { provider } = await import("../server/provider");
  const con = await provider().connect({
    versions: [1],
    clientInfo: { name: "test", version: "1" },
    capabilities: PROVIDER_CAPABILITIES,
  });
  const events: any[] = [];
  con.onEvent((e) => events.push(e));
  let requests = 0;
  let effort;
  globalThis.fetch = (async (_url: any, o: any) => {
    effort = JSON.parse(o.body).output_config?.effort;
    requests++;
    return stream();
  }) as any;
  const config = {
    cwd: tmp,
    settings: {},
    persist: true,
    env: {
      CONSTELLATION_CHAT: "chat1",
      CONSTELLATION_WORKSPACE: "sample-work",
    },
    mcpServers: {},
  };
  await con.send({ type: "catalog", requestId: "req" });
  await con.send({
    type: "session.open",
    sessionId: "one",
    requestId: "one",
    history: "skip",
    config: {
      ...config,
      thinkingOption: "default",
      providerOptions: { effort: "medium" },
    },
  });
  const latest = () =>
    events.findLast((e) => e.type === "session.config").config;
  assert.deepEqual(latest().thinkingOptions, []);
  assert.equal(latest().providerOptions.effort, "medium");
  assert.equal(
    latest().controls.filter((x: any) => x.key === "effort").length,
    1,
  );
  for (const control of latest().controls) {
    assert.ok(control.description);
    if (control.type === "select")
      assert.ok(control.choices.every((c: any) => c.description));
  }
  const change = async (changes: any) =>
    con.send({
      type: "session.configure",
      sessionId: "one",
      requestId: "setting",
      changes,
    });
  const choices = latest().models;
  assert.match(
    choices.find((m: any) => m.id === "claude-sonnet-5-5").label,
    /Anthropic API/,
  );
  assert.match(
    choices.find((m: any) => m.id === "aws:claude-sonnet-5-5").label,
    /AWS/,
  );
  await change({ model: "aws:claude-sonnet-5-5" });
  assert.equal(latest().model, "aws:claude-sonnet-5-5");
  assert.ok(!latest().controls.some((c: any) => c.key === "filesApi"));
  await change({ model: "claude-sonnet-5-5" });
  await change({ thinkingOption: "low" });
  assert.equal(latest().providerOptions.effort, "low");
  await change({ providerOptions: { effort: null } });
  assert.equal(latest().providerOptions.effort, "default");
  for (const effort of ["low", "medium", "xhigh", "max", "default", "high"]) {
    await change({ thinkingOption: "default", providerOptions: { effort } });
    assert.equal(latest().providerOptions.effort, effort);
  }
  await change({ providerOptions: { cache: "1h" } });
  assert.equal(latest().providerOptions.effort, "high");
  await change({ providerOptions: { effort: "typo" } });
  assert.equal(events.at(-1).type, "request.failed");
  assert.equal(latest().providerOptions.effort, "high");
  await con.send({
    type: "session.prompt",
    sessionId: "one",
    prompt: {
      clientMessageId: "msg1",
      delivery: "auto",
      input: { type: "message", content: [{ type: "text", text: "hi" }] },
    },
  });
  for (let i = 0; i < 100 && !events.find((x) => x.state === "completed"); i++)
    await new Promise((r) => setTimeout(r, 10));
  assert.ok(events.find((e) => e.state === "completed"));
  await con.send({
    type: "session.open",
    sessionId: "two",
    requestId: "two",
    history: "replay",
    config,
    persistence: events.find((e) => e.type === "session.opened").persistence,
  });
  for (const e of events) ProviderEventSchema.parse(e);
  assert.ok(
    events.find((e) => e.sessionId === "two" && e.item?.text === "hello"),
  );
  assert.equal(requests, 1);
  assert.equal(effort, "high");
  await con.close();
});
test("USD stop blocks unpriced requests and concurrent spending", async () => {
  const { configure, reserve } = await state;
  const s = { chat: "priced" };
  configure(s, "openai", {
    budget: 0.01,
    model: "model",
    price: 3,
    out: 15,
    read: 0.3,
  });
  assert.throws(() => reserve(s, "openai", "model", "image"));
  const charge = reserve(s, "openai", "model", "chat");
  assert.throws(() => reserve(s, "openai", "model", "chat"));
  charge.finish("done", { input: 10000, output: 1 });
  assert.throws(() => reserve(s, "openai", "model", "chat"));
});
test("provider destinations and image generation for the other services", async () => {
  const { configure } = await state;
  const { service } = await services;
  for (const [provider, host] of [
    ["xai", "api.grok.com"],
    ["gemini", "generativelanguage.googleapis.com"],
    ["openrouter", "openrouter.ai"],
  ] as const) {
    configure(scope, provider, {}, "dummy-" + provider);
    const sample =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
    let send: any;
    globalThis.fetch = (async (url: string, init: any) => {
      send = { url, headers: init.headers };
      return Response.json(
        provider === "gemini"
          ? {
              candidates: [
                { content: { parts: [{ inlineData: { data: sample } }] } },
              ],
            }
          : provider === "xai"
            ? { data: [{ b64_json: sample }] }
            : {
                choices: [
                  {
                    message: {
                      images: [
                        {
                          image_url: { url: "data:image/png;base64," + sample },
                        },
                      ],
                    },
                  },
                ],
              },
      );
    }) as any;
    assert.match(
      await service(
        scope,
        tmp,
        { provider, action: "image", prompt: "test" },
        signal,
      ),
      /png$/,
    );
    assert.equal(new URL(send.url).host, host);
    assert.equal(
      send.headers.authorization ?? send.headers["x-goog-api-key"],
      provider === "gemini" ? "dummy-gemini" : "Bearer dummy-" + provider,
    );
  }
});
test("MCP uses configured host only, negotiates session and carries result", async () => {
  const { invoke } = await import("../server/mcp");
  const calls: string[] = [];
  globalThis.fetch = (async (url: URL, o: any) => {
    const { method, id } = JSON.parse(o.body);
    calls.push(method);
    if (method === "notifications/initialized")
      return new Response(null, { status: 202 });
    return Response.json(
      { id, result: { protocolVersion: "2025-06-18", tools: [] } },
      { headers: { "mcp-session-id": "mock" } },
    );
  }) as any;
  assert.match(
    await invoke(
      { test: { type: "http", url: "https://example.test" } },
      "test",
      "",
      {},
      signal,
    ),
    /tools/,
  );
  assert.deepEqual(calls, [
    "initialize",
    "notifications/initialized",
    "tools/list",
  ]);
  await assert.rejects(() => invoke({}, "unknown", "", {}, signal));
});
test("OpenAI tool call cannot edit files after refusal", async () => {
  const { turn } = await engine;
  let requests = 0,
    approvals = 0;
  globalThis.fetch = (async () => {
    requests++;
    return Response.json({
      output:
        requests === 1
          ? [
              {
                type: "function_call",
                call_id: "a",
                name: "replace",
                arguments: JSON.stringify({
                  file: "deny",
                  before: "",
                  after: "bad",
                }),
              },
            ]
          : [
              {
                type: "message",
                role: "assistant",
                content: [{ type: "output_text", text: "denied" }],
              },
            ],
    });
  }) as any;
  const result = await turn(
    {
      ...ctx,
      mode: "build",
      model: "openai",
      approve: async () => {
        approvals++;
        return false;
      },
    },
    [],
    "test",
  );
  assert.equal(approvals, 1);
  assert.equal(result.response, "denied");
  assert.equal(fs.existsSync(path.join(tmp, "deny")), false);
});
test("uncertain image operation never retries or exposes provider error text", async () => {
  const { service } = await services;
  let n = 0;
  globalThis.fetch = (async () => {
    n++;
    throw Error("dummy-key-A");
  }) as any;
  await assert.rejects(
    () =>
      service(
        scope,
        tmp,
        { provider: "openai", action: "image", prompt: "hi" },
        signal,
      ),
    (e) => !String(e).includes("dummy-key-A"),
  );
  assert.equal(n, 1);
  assert.equal((await state).snapshot(scope).usage[0].status, "uncertain");
});
test("plugin attaches only on supported sessions and propagates direct scope", async () => {
  const contribute = (await import("../index.server")).default;
  let hook: any;
  const cleanup = contribute({
    registerProvider() {},
    handle() {},
    addHook(_name: string, f: any) {
      hook = f;
    },
  } as any);
  const request = {
    agentId: "chat1",
    workspaceId: "work",
    capabilities: { tools: true, disabledTools: [] },
    provider: "codex",
    tools: [],
  };
  const attached = await hook({ request });
  assert.equal(attached.tools[0].name, "constellation_api");
  assert.equal(
    await hook({ request: { ...request, background: true } }),
    undefined,
  );
  assert.equal(
    await hook({ request: { ...request, capabilities: { tools: false } } }),
    undefined,
  );
  assert.equal(
    (await hook({ request: { ...request, provider: "constellation" } })).env
      .CONSTELLATION_CHAT,
    "chat1",
  );
  cleanup();
});
test("another process can reopen the encrypted vault after restart", async () => {
  const { spawnSync } = await import("node:child_process");
  const code = `const s=require('./server/state.ts');if(s.route({},'anthropic').secret)throw Error('unexpected access');s.unlock('test only phrase');if(s.route({},'anthropic').secret!=='dummy-key-A')throw Error('did not persist');s.configure({},'openrouter',{},'new dummy key');s.lock()`;
  const run = spawnSync(process.execPath, ["--import", "tsx", "-e", code], {
    env: { ...process.env, PASEO_HOME: tmp },
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr);
  const { root } = await state;
  const contents = fs.readFileSync(path.join(root, "keys.json"), "utf8");
  assert.ok(!contents.includes("new dummy key"));
  assert.ok(!contents.includes("test only phrase"));
});
test("native editor checks approval, paths, line insertions and exact edits", async () => {
  const { nativeTool, editor } = await import("../server/claude");
  const run = (data: any) =>
    nativeTool({ ...ctx, approve: async () => true }, editor, {
      path: "native",
      ...data,
    });
  await assert.rejects(
    nativeTool(ctx, editor, {
      command: "create",
      path: "native",
      file_text: "no",
    }),
    /Denied/,
  );
  await run({ command: "create", file_text: "one\r\nthree\r\n" });
  await run({ command: "insert", insert_line: 1, insert_text: "two" });
  await run({ command: "str_replace", old_str: "two", new_str: "2" });
  assert.equal(
    fs.readFileSync(path.join(tmp, "native"), "utf8"),
    "one\r\n2\r\nthree\r\n",
  );
  assert.match(await run({ command: "view", view_range: [2, 2] }), /2\t2/);
  await assert.rejects(
    run({ command: "create", path: "../outside", file_text: "x" }),
    /Restricted/,
  );
  await assert.rejects(nativeTool(ctx, "bash", { command: "pwd" }), /Denied/);
  if (process.platform !== "win32")
    assert.match(
      await nativeTool({ ...ctx, approve: async () => true }, "bash", {
        command: "echo $BASH_VERSION",
      }),
      /\d+\.\d+/,
    );
});
test("Haiku prompt tier includes cached input", async () => {
  const { estimate } = await import("../server/billing");
  const config = (await state).route(
    scope,
    "anthropic",
    "claude-haiku-5-5",
  ).config;
  const u = {
    input_tokens: 1,
    cache_read_input_tokens: 99999,
    output_tokens: 1,
  };
  assert.equal(
    estimate(u, config, "5m").patch.usd,
    (0.1 + 99999 * 0.01 + 0.5) / 1e6,
  );
  assert.equal(
    estimate({ ...u, input_tokens: 2 }, config, "5m").patch.usd,
    (1 + 99999 * 0.05 + 2.5) / 1e6,
  );
});
test("Files API reuses only local uploads, cleans up and preserves history", async () => {
  const { Documents, sources } = await import("../server/claude");
  const docs = new Documents("test");
  const frames = [
    {
      role: "user",
      content: [
        {
          type: "tool_result",
          content: [
            { type: "document", source: { type: "base64", data: "JVBERi0=" } },
          ],
        },
      ],
    },
  ];
  const calls: string[] = [];
  globalThis.fetch = (async (url: string, o: any) => {
    calls.push(o.method + " " + url);
    if (o.method === "POST")
      assert.equal(o.body.get("expires_in_seconds"), "3600");
    return Response.json({ id: "file_123" });
  }) as any;
  await docs.messages(frames, signal, false, true);
  assert.equal(calls.length, 0);
  for (let i = 0; i < 2; i++) {
    const sent = await docs.messages(frames, signal, true, true);
    assert.deepEqual(sent[0].content[0].content[0].source, {
      type: "file",
      file_id: "file_123",
    });
  }
  await docs.dispose();
  assert.equal(calls.length, 2);
  assert.match(calls[1], /^DELETE .*files\/file_123$/);
  assert.equal(frames[0].content[0].content[0].source.type, "base64");
  assert.match(
    sources([
      {
        citations: [
          {
            document_index: 0,
            document_title: "guide.pdf",
            start_page_number: 2,
            end_page_number: 5,
          },
        ],
      },
    ]),
    /guide.pdf · p. 2–4/,
  );
});

test("AWS streams with file credentials only, rotates and never persists them", async (t) => {
  const { turn } = await engine;
  const s = await state;
  const old = process.env.HOME;
  process.env.HOME = tmp;
  t.after(() => {
    process.env.HOME = old;
    delete process.env.ANTHROPIC_AWS_BASE_URL;
    delete process.env.ANTHROPIC_AWS_API_KEY;
  });
  process.env.ANTHROPIC_AWS_BASE_URL = "https://override.invalid";
  process.env.ANTHROPIC_AWS_API_KEY = "ignored";
  const file = path.join(tmp, ".claude/bedrock.env");
  fs.mkdirSync(path.dirname(file));
  const write = (k: string) =>
    fs.writeFileSync(
      file,
      `export ANTHROPIC_AWS_WORKSPACE_ID='wrkspc_mock'
AWS_REGION=us-east-1
ANTHROPIC_AWS_API_KEY="${k}"
CLAUDE_CODE_USE_ANTHROPIC_AWS=0`,
      { mode: 0o600 },
    );
  const calls: any[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push({
      url: String(url),
      headers: new Headers(init.headers),
      body: init.body && JSON.parse(String(init.body)),
    });
    if (!init.body) return Response.json({ data: [] });
    return stream();
  });
  const settings = { ...ctx, model: "aws" as const, pick: "claude-opus-5-5" };
  assert.throws(() => s.configure({}, "aws", {}, "dummy", true));
  assert.equal(s.route({}, "aws").secret, undefined);
  write("dummy-A");
  s.unlock("test only phrase");
  assert.equal((await turn(settings, [], "hello")).response, "hello");
  assert.equal(
    calls[0].url,
    "https://aws-external-anthropic.us-east-1.api.aws/v1/messages",
  );
  assert.equal(calls[0].headers.get("authorization"), "Bearer dummy-A");
  assert.equal(calls[0].headers.get("anthropic-workspace-id"), "wrkspc_mock");
  assert.equal(calls[0].body.model, "claude-opus-5-5");
  assert.equal(s.snapshot({}).usage[0].vendor, "aws");
  write("dummy-B");
  await (await services).test({}, "aws");
  assert.equal(calls[1].headers.get("authorization"), "Bearer dummy-B");
  assert.equal(
    calls[1].url,
    "https://aws-external-anthropic.us-east-1.api.aws/v1/models",
  );
  write("");
  await assert.rejects((await services).test({}, "aws"), /workspace ID/);
  fs.chmodSync(file, 0o644);
  assert.equal(s.route({}, "aws").secret, undefined);
  assert.equal(calls.length, 2);
  assert.doesNotMatch(JSON.stringify(s.snapshot({})), /dummy-[AB]|wrkspc_mock/);
  assert.doesNotMatch(
    fs.readFileSync(path.join(s.root, "state.json"), "utf8"),
    /dummy-[AB]|wrkspc_mock/,
  );
});
test("advanced Claude options reach the API and require token-count approval", async () => {
  const { turn } = await engine;
  const sent: any[] = [];
  globalThis.fetch = (async (url: any, o: any) => {
    sent.push({
      url: String(url),
      body: JSON.parse(o.body),
      beta: new Headers(o.headers).get("anthropic-beta"),
    });
    if (String(url).includes("count_tokens"))
      return Response.json({ input_tokens: 2048 });
    return stream();
  }) as any;
  await turn(
    {
      ...ctx,
      pick: "claude-opus-5-5",
      autoCompact: true,
      approve: async () => true,
      advanced: {
        fast: true,
        codeExecution: true,
        skills: "pptx",
        contextPolicy: "both",
        compactAt: "100000",
        countTokens: true,
        browser: true,
        computer: true,
      },
    },
    [],
    "hi",
  );
  assert.match(sent[0].url, /count_tokens/);
  assert.equal(sent[0].body.speed, "fast");
  assert.match(sent[0].beta ?? "", /fast-mode/);
  assert.equal(sent[1].body.speed, "fast");
  assert.ok(
    sent[1].body.tools.some((t: any) => t.type === "code_execution_20260521"),
  );
  assert.equal(sent[1].body.container.skills[0].skill_id, "pptx");
  assert.equal(
    sent[1].body.context_management.edits.find(
      (e: any) => e.type === "compact_20260112",
    ).trigger.value,
    100000,
  );
  assert.ok(
    sent[1].body.context_management.edits.some(
      (e: any) => e.type === "clear_tool_uses_20250919",
    ),
  );
  assert.ok(
    sent[1].body.tools.some((t: any) => t.type === "browser_toolset_20260801"),
  );
  assert.ok(
    sent[1].body.tools.some((t: any) => t.type === "computer_toolset_20260801"),
  );
  await assert.rejects(
    () =>
      turn(
        {
          ...ctx,
          advanced: { countTokens: true },
          approve: async () => false,
        },
        [],
        "no",
      ),
    /Denied/,
  );
  assert.equal(
    sent.filter(
      (x) => x.url.includes("/messages") && !x.url.includes("count_tokens"),
    ).length,
    1,
  );
  await assert.rejects(
    () =>
      turn(
        {
          ...ctx,
          pick: "claude-haiku-5-5",
          advanced: { fast: true },
        },
        [],
        "hi",
      ),
    /Fast mode/,
  );
});
test("browser and desktop actions stay off until approved", async () => {
  const { turn } = await engine;
  let approvals = 0;
  let n = 0;
  globalThis.fetch = (async () => {
    n++;
    return n === 1
      ? stream(
          {},
          {
            name: "navigate",
            toolset_name: "browser",
            input: { url: "https://example.test" },
          },
        )
      : stream();
  }) as any;
  const result = await turn(
    {
      ...ctx,
      advanced: { browser: true },
      approve: async () => {
        approvals++;
        return false;
      },
    },
    [],
    "open",
  );
  assert.equal(approvals, 1);
  assert.match(result.response, /Denied|hello/);
});
test("hosted code files download into the workspace", async () => {
  const { turn } = await engine;
  const calls: string[] = [];
  globalThis.fetch = (async (url: any, o: any) => {
    const u = String(url);
    calls.push((o.method ?? "GET") + " " + u);
    if (u.includes("/files/file_abc/content"))
      return new Response("hello-file", { status: 200 });
    if (u.includes("/files/file_abc") && o.method === "DELETE")
      return Response.json({ id: "file_abc", type: "file_deleted" });
    if (u.includes("/files/file_abc"))
      return Response.json({
        id: "file_abc",
        filename: "report.pptx",
        downloadable: true,
      });
    return stream({ container: { id: "container_test" } }, undefined, [
      {
        type: "code_execution_tool_result",
        tool_use_id: "x",
        content: {
          type: "code_execution_result",
          stdout: "",
          stderr: "",
          return_code: 0,
          content: [{ type: "code_execution_output", file_id: "file_abc" }],
        },
      },
    ]);
  }) as any;
  const result = await turn(
    { ...ctx, advanced: { codeExecution: true } },
    [],
    "make a deck",
  );
  assert.match(result.response, /constellation\/report.pptx/);
  assert.equal(
    fs.readFileSync(path.join(tmp, "constellation/report.pptx"), "utf8"),
    "hello-file",
  );
  assert.ok(calls.some((c) => c.startsWith("DELETE ") && c.includes("file_abc")));
});
