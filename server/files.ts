import fs from "node:fs";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { Safe, root } from "./state";
import { spawn } from "node:child_process";
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
export function local(cwd: string, file: string) {
  const base = fs.realpathSync(cwd);
  if (
    !file ||
    path.isAbsolute(file) ||
    file.includes("\0") ||
    file.includes(":")
  )
    throw new Safe("Use a workspace-relative file.");
  let p = base;
  for (const name of file.split(/[\\/]/)) {
    if (name === "." || !name) continue;
    if (
      /^(\.\.|\.git|\.env.*|\.ssh|\.aws|\.paseo|\.npmrc|\.config|\.gnupg|id_rsa.*|.*\.(key|pem|p12))$/i.test(
        name,
      )
    )
      throw new Safe("Restricted path.");
    p = path.join(p, name);
    if (
      p === root ||
      p.startsWith(root + path.sep) ||
      (fs.existsSync(p) && fs.lstatSync(p).isSymbolicLink())
    )
      throw new Safe("Restricted path or symlink.");
  }
  return p;
}
export function read(cwd: string, file: string, max = 150000) {
  const p = local(cwd, file),
    st = fs.lstatSync(p);
  if (!st.isFile() || st.size > max)
    throw new Safe("File too large or not a regular file.");
  return fs.readFileSync(p);
}
const hidden =
  /^(\.git|\.env.*|\.ssh|\.aws|\.paseo|\.npmrc|\.config|\.gnupg|id_rsa.*|.*\.(key|pem|p12))$/i;
export function inspect(cwd: string, file: string, offset = 1, limit = 400) {
  const p = local(cwd, file);
  if (fs.lstatSync(p).isDirectory())
    return fs
      .readdirSync(p, { withFileTypes: true })
      .filter((f) => !hidden.test(f.name) && !f.isSymbolicLink())
      .slice(0, 500)
      .map((f) => f.name + (f.isDirectory() ? "/" : ""))
      .join("\n");
  const b = read(cwd, file, 1000000),
    lines = b.toString().split("\n"),
    from = Math.max(1, offset),
    part = lines.slice(from - 1, from - 1 + limit);
  let out = part.map((l, i) => from + i + "\t" + l).join("\n");
  if (out.length > 60000)
    out = out.slice(0, 60000) + "\n[output cut; use offset and limit]";
  const end = from - 1 + part.length;
  return (
    hash(b) +
    "\nLines " +
    from +
    "-" +
    end +
    " of " +
    lines.length +
    (end < lines.length
      ? " (call again with offset " + (end + 1) + " for more)"
      : "") +
    "\n" +
    out
  );
}
export function search(cwd: string, pattern: string, dir = ".", glob = "") {
  let re: RegExp;
  try {
    re = new RegExp(pattern);
  } catch {
    throw new Safe("Invalid regular expression.");
  }
  const globRe = glob
    ? new RegExp(
        "^" +
          glob
            .replace(/[.+^${}()|[\]\\]/g, "\\$&")
            .replace(/\*/g, ".*")
            .replace(/\?/g, ".") +
          "$",
      )
    : undefined;
  const base = local(cwd, dir),
    root0 = fs.realpathSync(cwd),
    hits: string[] = [];
  let seen = 0;
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (hits.length >= 100 || seen > 5000) return;
      if (
        hidden.test(e.name) ||
        e.isSymbolicLink() ||
        e.name === "node_modules"
      )
        continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.isFile()) {
        seen++;
        const rel = path.relative(root0, f);
        if (globRe && !globRe.test(e.name) && !globRe.test(rel)) continue;
        if (fs.statSync(f).size > 1000000) continue;
        const text = fs.readFileSync(f).toString();
        if (text.includes("\0")) continue;
        text.split("\n").forEach((l, i) => {
          if (hits.length < 100 && re.test(l))
            hits.push(rel + ":" + (i + 1) + ": " + l.slice(0, 200));
        });
      }
    }
  };
  if (fs.lstatSync(base).isDirectory()) walk(base);
  else throw new Safe("Search path must be a directory.");
  return hits.length ? hits.join("\n") : "No matches.";
}
export function create(cwd: string, file: string, bytes: Buffer) {
  if (!bytes.length || bytes.length > 25000000)
    throw new Safe("Invalid media size.");
  const p = local(cwd, file);
  fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o755 });
  fs.writeFileSync(p, bytes, { flag: "wx", mode: 0o644 });
  return file;
}
export function edit(cwd: string, file: string, before: string, after: string) {
  const p = local(cwd, file);
  if (!before) {
    fs.writeFileSync(p, after, { flag: "wx", mode: 0o644 });
    return "Created " + file;
  }
  const b = read(cwd, file),
    s = b.toString();
  if (!Buffer.from(s).equals(b) || s.split(before).length !== 2)
    throw new Safe("Expected one exact match in a UTF-8 file.");
  return replaceBytes(
    cwd,
    file,
    b,
    s.replace(before, () => after),
  );
}
function replaceBytes(cwd: string, file: string, b: Buffer, updated: string) {
  const p = local(cwd, file);
  const tmp = p + "." + randomUUID();
  fs.writeFileSync(tmp, updated, {
    flag: "wx",
    mode: fs.statSync(p).mode & 0o777,
  });
  try {
    if (!read(cwd, file).equals(b)) throw new Safe("File changed.");
    fs.renameSync(tmp, p);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
  return "Edited " + file;
}
export function command(
  cwd: string,
  cmd: string,
  signal: AbortSignal,
  bash = false,
) {
  signal.throwIfAborted();
  return new Promise<string>((resolve, reject) => {
    const unix = process.platform !== "win32";
    const child = spawn(
      bash ? "/bin/bash" : unix ? "/bin/sh" : "cmd.exe",
      unix ? ["-c", cmd] : ["/d", "/s", "/c", cmd],
      {
        cwd,
        detached: unix,
        stdio: ["ignore", "pipe", "pipe"],
        env: { PATH: process.env.PATH, LANG: "C.UTF-8" },
      },
    );
    let data = "";
    function stop() {
      try {
        if (unix && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {}
    }
    const timer = setTimeout(stop, 60000);
    signal.addEventListener("abort", stop, { once: true });
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (b) => {
        if (data.length < 20000)
          data += b.toString().slice(0, 20000 - data.length);
      });
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      resolve("Exit " + code + "\n" + data);
    });
  });
}

export function insert(cwd: string, file: string, line: number, text: string) {
  const bytes = read(cwd, file);
  const original = bytes.toString();
  if (!Buffer.from(original).equals(bytes)) throw new Safe("Expected UTF-8.");
  const sep = original.includes("\r\n") ? "\r\n" : "\n";
  const lines = original ? original.split(sep) : [];
  if (lines.at(-1) === "") lines.pop();
  if (line > lines.length) throw new Safe("Insertion is past the last line.");
  lines.splice(line, 0, text.replace(/\r?\n$/, ""));
  const updated = lines.join(sep) + (original.endsWith("\n") ? sep : "");
  return replaceBytes(cwd, file, bytes, updated);
}
