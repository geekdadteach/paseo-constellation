export function stream(extra = {}, tool?: { name: string; input: unknown }) {
  const events = [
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
      },
    },
    {
      type: "content_block_start",
      index: 0,
      content_block: tool
        ? { type: "tool_use", id: "toolu_1", name: tool.name, input: {} }
        : { type: "text", text: "" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: tool
        ? { type: "input_json_delta", partial_json: JSON.stringify(tool.input) }
        : { type: "text_delta", text: "hello" },
    },
    { type: "content_block_stop", index: 0 },
    {
      type: "message_delta",
      delta: {
        stop_reason: tool ? "tool_use" : "end_turn",
        stop_sequence: null,
      },
      usage: { output_tokens: 3, ...extra },
    },
    { type: "message_stop" },
  ];
  return new Response(
    events
      .map((e) => "event: " + e.type + "\ndata: " + JSON.stringify(e) + "\n\n")
      .join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}
