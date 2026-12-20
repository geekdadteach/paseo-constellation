import {
  defineAgentTool,
  type PluginServerContext,
} from "@getpaseo/plugin/server";
import { media, control, manual } from "./shared/api";
import {
  approval,
  configure,
  decide,
  lock,
  memory,
  message,
  snapshot,
  unlock,
} from "./server/state";
import { details, service, test } from "./server/services";
import { provider } from "./server/provider";
import { start, change, status, stop } from "./server/hub";
export default function contribute(server: PluginServerContext) {
  void start().catch(() => {});
  server.registerProvider(provider());
  server.handle(manual, async ({ agent, request }, { paseo }) => {
    try {
      const ref = paseo.agents.ref(agent);
      await ref.refresh();
      if (!ref.cwd) return { text: "Open the chat before using this panel." };
      return {
        text: await service(
          { chat: ref.id, workspace: ref.workspaceId ?? undefined },
          ref.cwd,
          request,
          AbortSignal.timeout(180000),
        ),
      };
    } catch (e) {
      return { text: message(e) };
    }
  });
  server.handle(control, async (i) => {
    let note = "";
    const s = i.scope;
    try {
      switch (i.op) {
        case "host":
        case "join":
        case "check":
        case "disconnect":
        case "add":
        case "allow":
        case "revoke":
        case "stop":
          note = await change(i.op, i.text ?? "");
          break;
        case "save":
          configure(s, i.vendor!, i.config ?? {}, i.key, i.temporary);
          note = i.key
            ? snapshot(s).vault === "open"
              ? "Key saved in the encrypted vault."
              : "Temporary key saved until plugin restart."
            : "Settings saved.";
          break;
        case "remove":
          configure(s, i.vendor!);
          note = "Override removed.";
          break;
        case "lock":
          lock();
          break;
        case "unlock":
          unlock(i.pass ?? "");
          break;
        case "memory":
          memory(s, i.text ?? "");
          note = "Instructions saved.";
          break;
        case "approve":
        case "deny":
          decide(s, i.text!, i.op === "approve");
          break;
        case "test":
          note = await test(s, i.vendor!);
          break;
      }
    } catch (e) {
      note = message(e);
    }
    return { ...snapshot(s, note), sharing: status() };
  });
  const tool = defineAgentTool({
    name: "constellation_api",
    description:
      "With user approval in the Constellation agent panel, ask a provider, generate images, edit a local image, use OpenAI speech or transcription, or xAI video and video_status. Claude batch accepts a JSON array of up to 10 prompts. Pass the job ID to batch_status, batch_results or batch_cancel. Only send the necessary prompt. Never include keys. Use file for workspace-relative input. Omit model to use configured defaults.",
    input: media,
    async execute(input, { agent, signal, notifications }) {
      const s = { chat: agent.id, workspace: agent.workspaceId ?? undefined };
      try {
        const detail = details(s, input);
        void notifications
          .send({
            title: "Constellation approval",
            body:
              "Review " +
              input.action +
              " via " +
              input.provider +
              " in this chat’s Constellation panel.",
          })
          .catch(() => {});
        if (!(await approval(s, detail, signal)))
          return { text: "Denied or expired. Do not repeat.", isError: true };
        return { text: await service(s, agent.cwd, input, signal) };
      } catch (e) {
        return { text: message(e), isError: true };
      }
    },
  });
  server.addHook("agent.open.before", async ({ request: r }) => {
    if (r.provider === "constellation")
      return {
        ...r,
        env: {
          ...r.env,
          CONSTELLATION_CHAT: r.agentId,
          CONSTELLATION_WORKSPACE: r.workspaceId ?? "",
        },
      };
    if (
      !r.capabilities.tools ||
      r.capabilities.disabledTools.includes(tool.name) ||
      r.background ||
      r.purpose === "history"
    )
      return;
    return { ...r, tools: [...r.tools, tool] };
  });
  return () => {
    stop();
    lock();
  };
}
