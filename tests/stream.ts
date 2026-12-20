export function stream(
  extra: Record<string, unknown> = {},
  tool?: { name: string; input: unknown; toolset_name?: string },
  extraBlocks: any[] = [],
) {
  const { container, ...usage } = extra as any;
  const main = tool
    ? {
        type: "tool_use",
        id: "toolu_1",
        name: tool.name,
        input: {},
        ...(tool.toolset_name ? { toolset_name: tool.toolset_name } : {}),
      }
    : { type: "text", text: "" };
  const blocks = [main, ...extraBlocks];
  const events: any[] = [
    {
      type: "message_start",
      message: {
        id: "msg_test",
        role: "assistant",
        type: "message",
        model: "claude-sonnet-4-6",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: {
          input_tokens: 48,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 5000,
          output_tokens: 0,
        },
        ...(container ? { container } : {}),
      },
    },
  ];
  blocks.forEach((block, index) => {
    events.push({ type: "content_block_start", index, content_block: block });
    if (tool && index === 0)
      events.push({
        type: "content_block_delta",
        index,
        delta: {
          type: "input_json_delta",
          partial_json: JSON.stringify(tool.input),
        },
      });
    else if (!tool && index === 0)
      events.push({
        type: "content_block_delta",
        index,
        delta: { type: "text_delta", text: "hello" },
      });
    events.push({ type: "content_block_stop", index });
  });
  events.push(
    {
      type: "message_delta",
      delta: {
        stop_reason: tool ? "tool_use" : "end_turn",
        stop_sequence: null,
      },
      usage: { output_tokens: 3, ...usage },
    },
    { type: "message_stop" },
  );
  return new Response(
    events
      .map((e) => "event: " + e.type + "\ndata: " + JSON.stringify(e) + "\n\n")
      .join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}
