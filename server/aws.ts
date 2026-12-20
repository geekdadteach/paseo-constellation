import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { AnthropicAws } from "./anthropic.js";
import { Safe } from "./state";

// Inspect the open descriptor to avoid following a replaced path. Never source
// this shell file, export its variables, or put its contents in plugin state.
function openFile() {
  if (!process.getuid || !constants.O_NOFOLLOW) return;
  try {
    const fd = openSync(
      join(homedir(), ".claude", "bedrock.env"),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const stat = fstatSync(fd);
      if (
        stat.isFile() &&
        stat.uid === process.getuid() &&
        !(stat.mode & 0o077) &&
        stat.size <= 65536
      )
        return fd;
    } catch {}
    closeSync(fd);
  } catch {}
}
export function hasAwsFile() {
  const fd = openFile();
  if (fd === undefined) return false;
  closeSync(fd);
  return true;
}
export function awsClient() {
  const fd = openFile();
  if (fd === undefined)
    throw new Safe(
      "Claude on AWS requires an owner-only ~/.claude/bedrock.env file.",
    );
  try {
    const {
      ANTHROPIC_AWS_WORKSPACE_ID: workspaceId,
      AWS_REGION: awsRegion,
      ANTHROPIC_AWS_API_KEY: apiKey,
    } = parseEnv(readFileSync(fd, "utf8"));
    if (
      !workspaceId ||
      !/^wrkspc_[a-zA-Z0-9_-]+$/.test(workspaceId) ||
      !awsRegion ||
      !/^[a-z]{2}(-[a-z]+)+-\d+$/.test(awsRegion) ||
      !apiKey ||
      !/^[!-~]+$/.test(apiKey)
    )
      throw new Error();
    return new AnthropicAws({
      workspaceId,
      awsRegion,
      apiKey,
      baseURL: "https://aws-external-anthropic." + awsRegion + ".api.aws",
      maxRetries: 0,
      timeout: 240000,
      logLevel: "off",
      fetch: (url, init) => fetch(url, { ...init, redirect: "error" }),
    });
  } catch {
    throw new Safe(
      "Check the Claude on AWS workspace ID, region and API key in ~/.claude/bedrock.env.",
    );
  } finally {
    closeSync(fd);
  }
}
export async function awsRequest(
  path: string,
  body: unknown,
  signal: AbortSignal,
  beta?: string,
  method?: string,
) {
  const client = awsClient();
  const headers = beta ? { "anthropic-beta": beta } : undefined;
  try {
    if (path === "/models" && !body)
      return await client.get("/v1/models", { signal }).asResponse();
    if (
      (path === "/messages" || path === "/messages/count_tokens") &&
      body &&
      method !== "GET"
    )
      return await client
        .post("/v1" + path, { body, signal, headers })
        .asResponse();
    if (
      /^\/files\/file_[a-zA-Z0-9_-]+(\/content)?$/.test(path) &&
      !body
    )
      return await (method === "DELETE"
        ? client.delete("/v1" + path, { signal, headers })
        : client.get("/v1" + path, { signal, headers })
      ).asResponse();
  } catch (err: any) {
    if (signal.aborted) throw signal.reason;
    throw new Safe(
      "Claude on AWS request failed" +
        (Number.isInteger(err?.status) ? " (HTTP " + err.status + ")" : "") +
        ". Check workspace, region, key and permissions.",
    );
  }
  throw new Safe("Unsupported Claude on AWS request.");
}
