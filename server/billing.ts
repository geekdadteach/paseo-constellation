import { claudeModels, type Settings } from "../shared/api";

type Tokens = {
  type?: string;
  model?: string;
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation?: {
    ephemeral_1h_input_tokens?: number;
    ephemeral_5m_input_tokens?: number;
  };
};
export type ClaudeUsage = Tokens & {
  iterations?: Tokens[];
  server_tool_use?: { web_search_requests?: number };
};
const size = (u: Tokens) =>
  u.input_tokens +
  (u.cache_creation_input_tokens ?? 0) +
  (u.cache_read_input_tokens ?? 0);
export function estimate(u: ClaudeUsage, config: Settings, ttl: string) {
  const extra =
    u.iterations?.filter(
      (x) => x.type === "compaction" || x.type === "advisor_message",
    ) ?? [];
  const last = u.iterations?.findLast((x) => x.type === "message") ?? u;
  let input = 0,
    output = 0,
    hit = 0,
    write = 0,
    advisorTokens = 0,
    writeHour = 0;
  let cost = 0,
    savings = 0,
    priced = true;
  for (const x of [u, ...extra]) {
    const advisor = x.type === "advisor_message";
    const rates = advisor ? claudeModels.find((m) => m.id === x.model) : config;
    const r = x.cache_read_input_tokens ?? 0,
      w = x.cache_creation_input_tokens ?? 0;
    const hour =
      x.cache_creation?.ephemeral_1h_input_tokens ??
      (x.cache_creation?.ephemeral_5m_input_tokens != null
        ? w - x.cache_creation.ephemeral_5m_input_tokens
        : ttl === "1h"
          ? w
          : 0);
    input += x.input_tokens;
    output += x.output_tokens;
    hit += r;
    write += w;
    writeHour += hour;
    if (advisor) advisorTokens += size(x) + x.output_tokens;
    if (
      rates?.price == null ||
      rates.out == null ||
      (r && rates.read == null)
    ) {
      priced = false;
      continue;
    }
    const factor =
      !advisor && config.model === "claude-haiku-5-5" && size(x) > 100000
        ? 5
        : 1;
    const cache =
      (hour * 2 + (w - hour) * 1.25) * rates.price + r * (rates.read ?? 0);
    cost +=
      factor *
      (x.input_tokens * rates.price + cache + x.output_tokens * rates.out);
    savings += factor * ((r + w) * rates.price - cache);
  }
  const searches = u.server_tool_use?.web_search_requests ?? 0;
  return {
    context: size(last) + last.output_tokens,
    patch: {
      input,
      output,
      hit,
      write,
      writeHour,
      advisorTokens,
      searches,
      ...(priced && (input || output || hit || write)
        ? { usd: cost / 1e6 + searches * 0.01, saving: savings / 1e6 }
        : {}),
    },
  };
}
