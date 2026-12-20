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
    countTokens(
      body: unknown,
      opts: { signal: AbortSignal; headers?: Record<string, string> },
    ): Promise<{ input_tokens: number }>;
    stream(
      body: unknown,
      opts: { signal: AbortSignal; headers?: Record<string, string> },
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

type AwsOptions = {
  apiKey: string;
  workspaceId: string;
  awsRegion: string;
  baseURL: string;
  maxRetries: number;
  timeout: number;
  logLevel: "off";
  fetch: typeof fetch;
};
type AwsResponse = { asResponse(): Promise<Response> };
export declare const AnthropicAws: new (options: AwsOptions) => Anthropic & {
  get(
    path: string,
    options: { signal: AbortSignal; headers?: Record<string, string> },
  ): AwsResponse;
  post(
    path: string,
    options: {
      body: unknown;
      signal: AbortSignal;
      headers?: Record<string, string>;
    },
  ): AwsResponse;
  delete(
    path: string,
    options: { signal: AbortSignal; headers?: Record<string, string> },
  ): AwsResponse;
};
