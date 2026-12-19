import { z } from "zod";
import { command, edit, insert, inspect } from "./files";
import { Safe } from "./state";
import { http } from "./services";

export const editor = "str_replace_based_edit_tool";
const file = z.string().min(1).max(1024);
const line = z.number().int().positive();
const operation = z.discriminatedUnion("command", [
  z.object({
    command: z.literal("view"),
    path: file,
    view_range: z.tuple([line, z.union([line, z.literal(-1)])]).optional(),
  }),
  z.object({ command: z.literal("create"), path: file, file_text: z.string() }),
  z.object({
    command: z.literal("str_replace"),
    path: file,
    old_str: z.string().min(1),
    new_str: z.string().default(""),
  }),
  z.object({
    command: z.literal("insert"),
    path: file,
    insert_line: z.number().int().nonnegative(),
    insert_text: z.string(),
  }),
]);
type Host = {
  cwd: string;
  signal: AbortSignal;
  approve: (name: string, detail: string) => Promise<boolean>;
};
export async function nativeTool(c: Host, name: string, args: unknown) {
  const parsed =
    name === editor
      ? operation.parse(args)
      : z
          .union([
            z.object({ restart: z.literal(true) }),
            z.object({ command: z.string().min(1).max(4000) }),
          ])
          .parse(args);
  if (
    !(await c.approve(
      name,
      JSON.stringify(parsed, null, 2) +
        "\nResults go to Claude. Bash runs on the host with your permissions.",
    ))
  )
    throw new Safe("Denied. Do not retry.");
  c.signal.throwIfAborted();
  if ("restart" in parsed)
    return "Fresh shell ready. Each command starts in the workspace.";
  if (name !== editor) return command(c.cwd, parsed.command, c.signal, true);
  const data = operation.parse(parsed);
  switch (data.command) {
    case "view": {
      const [start, end] = data.view_range ?? [1, -1];
      if (end !== -1 && end < start) throw new Safe("Invalid view range.");
      return inspect(
        c.cwd,
        data.path,
        start,
        end === -1 ? 400 : Math.min(2000, end - start + 1),
      );
    }
    case "create":
      return edit(c.cwd, data.path, "", data.file_text);
    case "str_replace":
      return edit(c.cwd, data.path, data.old_str, data.new_str);
    case "insert":
      return insert(c.cwd, data.path, data.insert_line, data.insert_text);
  }
}

// Keep portable inline documents in history. Only the outgoing copy uses file IDs.
export class Documents {
  private ids = new Map<object, string>();
  constructor(private key: string) {}
  async messages(
    frames: any[],
    signal: AbortSignal,
    upload: boolean,
    citations: boolean,
  ) {
    const out = [];
    for (const frame of frames) {
      if (frame.role !== "user" || !Array.isArray(frame.content)) {
        out.push(frame);
        continue;
      }
      const content = [];
      for (const block of frame.content) {
        if (block.type !== "tool_result" || !Array.isArray(block.content)) {
          content.push(block);
          continue;
        }
        const parts = [];
        for (const part of block.content) {
          if (part.type !== "document" || part.source?.type !== "base64") {
            parts.push(part);
            continue;
          }
          let source = part.source;
          if (upload) {
            let id = this.ids.get(part);
            if (!id) {
              const form = new FormData();
              form.set(
                "file",
                new Blob([new Uint8Array(Buffer.from(source.data, "base64"))], {
                  type: "application/pdf",
                }),
                "document.pdf",
              );
              form.set("expires_in_seconds", "3600");
              const res = await http(
                "anthropic",
                this.key,
                "/files",
                form,
                signal,
              );
              id = z
                .object({ id: z.string().regex(/^file_[a-zA-Z0-9_-]+$/) })
                .parse(await res.json()).id;
              this.ids.set(part, id);
            }
            source = { type: "file", file_id: id };
          }
          parts.push({
            ...part,
            source,
            ...(citations ? { citations: { enabled: true } } : {}),
          });
        }
        content.push({ ...block, content: parts });
      }
      out.push({ ...frame, content });
    }
    return out;
  }
  async dispose() {
    await Promise.allSettled(
      [...this.ids.values()].map((id) =>
        http(
          "anthropic",
          this.key,
          "/files/" + id,
          null,
          AbortSignal.timeout(5000),
          "DELETE",
        ),
      ),
    );
  }
}
export function sources(content: any[]) {
  const refs = new Set<string>();
  for (const b of content)
    for (const x of b.citations ?? []) {
      if (/^https?:\/\//i.test(x.url)) refs.add(x.url);
      else if (x.document_index != null) {
        const page = x.start_page_number;
        const end = x.end_page_number - 1;
        refs.add(
          (x.document_title || "Document " + (x.document_index + 1)) +
            (page ? " · p. " + page + (end > page ? "–" + end : "") : ""),
        );
      }
    }
  return refs.size ? "\n\n" + [...refs].join("\n") : "";
}
