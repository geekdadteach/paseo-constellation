import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import https from "node:https";

import { stream } from "./stream";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sharing-"));
process.env.PASEO_HOME = tmp;
const links = import("../server/links"),
  state = import("../server/state"),
  hub = import("../server/hub");
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
test("network addresses are restricted to tailnet IPv4", async () => {
  const { address } = await links;
  for (const s of [
    "127.0.0.1",
    "localhost",
    "100.63.0.1",
    "100.128.0.0",
    "100.64.0.1:8080",
  ])
    assert.throws(() => address(s));
  assert.equal(address("100.64.1.2"), "100.64.1.2");
});
test("measurement requires a completed stream and includes cache and output", async () => {
  const { measure } = await hub;
  const data = await stream().text();
  const bill = (s: string) =>
    measure("anthropic", "claude-sonnet-5-5", "5m", s, "text/event-stream");
  assert.deepEqual(bill(data.split("event: message_stop")[0]), {});
  assert.equal(bill(data).hit, 5000);
  assert.equal(bill(data).output, 3);
  assert.ok(bill(data).usd);
});
test("shared routing respects local overrides, locks and blocks", async () => {
  const { store } = await links;
  const { route, configure, sharedKey } = await state;
  store({
    link: { ip: "100.64.0.1", cert: "test", token: "dummy", active: false },
  });
  assert.notEqual(route({}, "anthropic").secret, sharedKey);
  store({
    link: { ip: "100.64.0.1", cert: "test", token: "dummy", active: true },
  });
  assert.equal(route({}, "anthropic").secret, sharedKey);
  configure({ chat: "one" }, "anthropic", {}, "local-test", true);
  assert.equal(route({ chat: "one" }, "anthropic").secret, "local-test");
  configure({ chat: "two" }, "anthropic", { disabled: true });
  assert.equal(route({ chat: "two" }, "anthropic").secret, undefined);
  store({});
});
test("TLS approval, scoped relay, hub accounting, limits, lock and revocation", async (t) => {
  const h = await hub,
    l = await links,
    s = await state;
  const id = l.identity();
  l.store({ hub: id });
  // Exercise the actual listener on an isolated ephemeral loopback port.
  let listener: https.Server | undefined;
  const original = https.Server.prototype.listen;
  const binding = t.mock.method(
    https.Server.prototype,
    "listen",
    function (this: https.Server) {
      listener = this;
      return Reflect.apply(original, this, [0, "127.0.0.1"]);
    },
  );
  t.after(() => h.stop());
  await h.start();
  binding.mock.restore();
  const addr = listener!.address();
  if (!addr || typeof addr === "string") throw Error();
  const port = addr.port;
  const token = "mock-dummy-token";
  async function call(path: string, data: any = {}, cred = token) {
    const body = JSON.stringify(data);
    return new Promise<{ status: number; text: string }>((resolve, reject) => {
      const req = https.request(
        {
          hostname: "127.0.0.1",
          port,
          servername: l.dns,
          ca: id.cert,
          method: "POST",
          path,
          headers: {
            "content-length": Buffer.byteLength(body),
            "content-type": "application/json",
            authorization: "Bearer " + cred,
          },
        },
        (r) => {
          let text = "";
          r.on("data", (chunk) => (text += chunk));
          r.on("end", () => resolve({ status: r.statusCode!, text }));
        },
      );
      req.on("error", reject);
      req.end(body);
    });
  }
  const peer = { id: l.digest(token), name: "test" };
  assert.equal((await call("/pair", peer)).status, 409);
  assert.equal((await call("/check")).status, 403);
  await h.change("add", "");
  assert.equal((await call("/pair", peer)).status, 200);
  const code = l.code(id.cert, peer.id);
  assert.equal(h.status().pending[0].code, code);
  await assert.rejects(h.change("allow", "mismatch"));
  assert.equal((await call("/check")).status, 403);
  await h.change("allow", code);
  assert.equal(h.status().adding, false);
  assert.equal((await call("/check")).status, 200);
  assert.equal((await call("/check", {}, "unknown")).status, 403);
  const api = "/api/anthropic/messages";
  assert.equal((await call(api)).status, 423);
  s.unlock("dummy test passphrase");
  s.configure({}, "anthropic", { limit: 1 }, "hub-test-secret");
  assert.equal((await call("/api/anthropic/files")).status, 400);
  assert.equal((await call("/api/anthropic/messages/batches")).status, 400);
  const body = { model: "claude-sonnet-5-5", messages: [] };
  assert.equal(
    (await call(api, { ...body, file_id: "file_mock" })).status,
    400,
  );
  let seen = "";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    seen = new Headers(init.headers).get("x-api-key")!;
    return stream();
  });
  const result = await call(api, body);
  assert.equal(result.status, 200);
  assert.equal(seen, "hub-test-secret");
  assert.ok(!result.text.includes(seen));
  assert.equal(s.snapshot({}).usage[0].hit, 5000);
  assert.match(s.snapshot({}).usage[0].device!, /test/);
  assert.equal((await call(api, body)).status, 429);
  const home = process.env.HOME;
  process.env.HOME = tmp;
  t.after(() => {
    process.env.HOME = home;
  });
  fs.mkdirSync(path.join(tmp, ".claude"));
  fs.writeFileSync(
    path.join(tmp, ".claude/bedrock.env"),
    "ANTHROPIC_AWS_WORKSPACE_ID=wrkspc_dummy\nAWS_REGION=us-west-2\nANTHROPIC_AWS_API_KEY=aws-dummy-token",
    { mode: 0o600 },
  );
  const aws = "/api/aws/messages";
  assert.equal((await call(aws, body)).status, 404);
  s.configure({}, "aws", { shareAws: true });
  assert.match((await call("/check")).text, /"aws"/);
  assert.equal((await call("/api/aws/files")).status, 400);
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(
      String(url),
      "https://aws-external-anthropic.us-west-2.api.aws/v1/messages",
    );
    const headers = new Headers(init.headers);
    assert.equal(headers.get("authorization"), "Bearer aws-dummy-token");
    assert.equal(headers.get("anthropic-workspace-id"), "wrkspc_dummy");
    assert.deepEqual(JSON.parse(String(init.body)), body);
    return stream();
  });
  const awsResult = await call(aws, body);
  assert.equal(awsResult.status, 200);
  assert.doesNotMatch(awsResult.text, /aws-dummy-token|wrkspc_dummy/);
  assert.equal(s.snapshot({}).usage[0].vendor, "aws");
  assert.equal(s.snapshot({}).usage[0].hit, 5000);
  s.configure({}, "aws", { shareAws: false });
  assert.equal((await call(aws, body)).status, 404);
  s.configure({}, "aws", { shareAws: true });
  s.lock();
  assert.equal((await call(aws, body)).status, 423);
  assert.equal((await call(api, body)).status, 423);
  await h.change("revoke", l.code(id.cert, peer.id));
  assert.equal((await call("/check")).status, 403);
});
