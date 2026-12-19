declare class Anthropic {
  constructor(options: {
    apiKey: string;
    authToken: null;
    baseURL: string;
    maxRetries: number;
    timeout: number;
    fetch: typeof fetch;
  });
  messages: {
    stream(
      body: unknown,
      opts: { signal: AbortSignal },
    ): {
      on(name: "streamEvent", fn: (event: any) => void): void;
      on(name: "text", fn: (text: string) => void): void;
      on(name: "thinking", fn: (delta: string, snapshot: string) => void): void;
      finalMessage(): Promise<{
        content: any[];
        stop_reason: string;
        usage: {
          input_tokens: number;
          output_tokens: number;
          cache_read_input_tokens?: number;
          cache_creation_input_tokens?: number;
        };
      }>;
    };
  };
}
export default Anthropic;
