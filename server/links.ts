import { createHash, randomBytes, X509Certificate } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import { isIPv4 } from "node:net";
import { join } from "node:path";
import { connect } from "node:tls";
import { request } from "node:https";
import { Readable } from "node:stream";
import { Safe, load, save, root } from "./state";
import type { Vendor } from "../shared/api";

export const port = 47681;
export const dns = "constellation.internal";
export type Peer = { id: string; name: string };
export type Link = { ip: string; cert: string; token: string; active: boolean };
export type Network = {
  hub?: { cert: string; key: string; peers: Peer[] };
  link?: Link;
};
export function network() {
  return load<Network>("sharing.json", {});
}
export function store(n: Network) {
  save("sharing.json", n);
}
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export const code = (cert: string, id: string) =>
  digest(new X509Certificate(cert).fingerprint256 + id)
    .slice(0, 12)
    .toUpperCase();
export function identity() {
  const dir = mkdtempSync(join(root, "tls-"));
  try {
    const key = join(dir, "private.pem");
    const config = join(dir, "req.cnf");
    writeFileSync(
      config,
      "[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=" +
        dns +
        "\n[ext]\nsubjectAltName=DNS:" +
        dns +
        "\n",
    );
    const cert = execFileSync(
      process.platform === "darwin" ? "/usr/bin/openssl" : "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:3072",
        "-nodes",
        "-keyout",
        key,
        "-days",
        "1825",
        "-sha256",
        "-config",
        config,
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    ).toString();
    return { cert, key: readFileSync(key, "utf8"), peers: [] as Peer[] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export function address(ip: string) {
  const [a, b] = ip.split(".").map(Number);
  if (!isIPv4(ip) || a !== 100 || b < 64 || b > 127)
    throw new Safe("Enter the hub’s Tailscale IPv4 address (100.x.x.x).");
  return ip;
}
export async function enroll(ip: string) {
  address(ip);
  // Only collect the public certificate here. Compare a code covering both identities before authorization.
  const cert = await new Promise<string>((resolve, reject) => {
    const s = connect(
      { host: ip, port, servername: dns, rejectUnauthorized: false },
      () => {
        const raw = s.getPeerCertificate().raw;
        s.destroy();
        if (raw) resolve(new X509Certificate(raw).toString());
        else reject(new Error());
      },
    );
    s.setTimeout(6000, () => s.destroy(new Error()));
    s.on("error", reject);
  });
  const token = randomBytes(32).toString("hex");
  const link = { ip, cert, token, active: false };
  const body = JSON.stringify({
    id: digest(token),
    name:
      hostname()
        .replace(/[^a-zA-Z0-9._-]/g, "-")
        .slice(0, 64) || "Computer",
  });
  await send(link, "/pair", Buffer.from(body), AbortSignal.timeout(8000));
  return link;
}
export async function send(
  link: Link,
  path: string,
  body: Buffer,
  signal: AbortSignal,
  headers: Record<string, string> = {},
) {
  return new Promise<Response>((resolve, reject) => {
    const req = request(
      {
        hostname: address(link.ip),
        port,
        servername: dns,
        ca: link.cert,
        rejectUnauthorized: true,
        agent: false,
        method: "POST",
        path,
        signal,
        headers: {
          ...headers,
          "content-length": String(body.length),
          ...(path === "/pair"
            ? {}
            : { authorization: "Bearer " + link.token }),
        },
      },
      (res) => {
        const status = res.statusCode ?? 500;
        if (status !== 200) {
          res.resume();
          reject(
            new Safe(
              (
                {
                  403: "Device not approved or revoked. Check Shared Vault on the hub.",
                  423: "Shared vault locked. Unlock Constellation on the hub.",
                  404: path.startsWith("/api/aws/")
                    ? "Open Claude on AWS on the hub and choose Share Claude on AWS. Check the host file."
                    : "No enabled, saved host key for this provider on the hub.",
                  429: "Hub request or spending limit blocked this call. Check usage on the hub.",
                  409: "Open Add computer on the hub first.",
                  400: "Unsupported shared request. Check the model and options.",
                } as Record<number, string>
              )[status] ??
                "Shared provider request failed (HTTP " +
                  status +
                  "). Check the hub and billing before retrying.",
            ),
          );
          return;
        }
        resolve(
          new Response(Readable.toWeb(res) as any, {
            headers: {
              "content-type": res.headers["content-type"] ?? "application/json",
            },
          }),
        );
      },
    );
    req.on("error", () =>
      reject(
        new Safe(
          "Cannot reach the trusted vault. Check Tailscale and the hub. Check usage before retrying.",
        ),
      ),
    );
    req.end(body);
  });
}
export async function relay(v: Vendor, path: string, request: Request) {
  const link = network().link;
  if (!link?.active) throw new Safe("Shared vault disconnected.");
  return send(
    link,
    "/api/" + v + path,
    Buffer.from(await request.arrayBuffer()),
    request.signal,
    {
      "content-type": request.headers.get("content-type") || "application/json",
      "anthropic-beta": request.headers.get("anthropic-beta") || "",
    },
  );
}
