export const efforts = [
  {
    value: "default",
    label: "Default",
    description: "Let the selected Claude model choose its usual effort.",
  },
  {
    value: "low",
    label: "Low",
    description: "Quick answers, summaries and simple edits.",
  },
  {
    value: "medium",
    label: "Medium",
    description: "A balance of speed and depth for everyday work.",
  },
  {
    value: "high",
    label: "High",
    description: "More reasoning for debugging and planning.",
  },
  {
    value: "xhigh",
    label: "Extra high",
    description: "For difficult problems with several moving parts.",
  },
  {
    value: "max",
    label: "Max",
    description: "Most reasoning. Can take longer and cost more.",
  },
];
export const cacheChoices = [
  {
    value: "off",
    label: "Off",
    description: "Skip prompt caching. Useful for one-off questions.",
  },
  {
    value: "5m",
    label: "5 minutes",
    description: "Reuse repeated input during quick follow-ups.",
  },
  {
    value: "1h",
    label: "1 hour",
    description: "For longer breaks. Costs more to start the cache.",
  },
];
export const modes = [
  {
    id: "chat",
    label: "Chat + delegation",
    description:
      "Discuss a task or approve a request to another service. No direct file or shell tools.",
  },
  {
    id: "read",
    label: "Inspect files",
    description:
      "Also let Claude search and read workspace files with approval.",
  },
  {
    id: "build",
    label: "Edit and run with approval",
    description:
      "Also allow edits, shell commands and connected tools. Commands run on your host.",
  },
];
export const extras = {
  filesApi: {
    label: "Reuse PDFs via Anthropic Files",
    description:
      "Off sends PDFs inline. On uploads them to your Anthropic workspace for reuse during the turn. Deletion is requested afterward, with a one-hour expiry.",
  },
  advisor: {
    label: "Ask Opus for a second opinion (paid)",
    description:
      "Claude can consult Opus 5.5 once per request. Advisor tokens cost extra. Unavailable with Fable and Mythos.",
  },
  autoCompact: {
    label: "Summarize long chats automatically",
    description:
      "When context fills up, Claude replaces earlier details with a summary. This costs tokens and can lose details.",
  },
  web: {
    label: "Search and read the web (paid)",
    description:
      "One switch for web search and page fetch. Searches cost extra. Fetched pages go to the selected provider and use tokens. AWS coverage can differ from direct Anthropic.",
  },
};
