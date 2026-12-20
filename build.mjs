import { build } from "esbuild";

// Ship both clients with the plugin. The host must never use an AWS profile.
await build({
  stdin: {
    contents:
      'export {default} from "@anthropic-ai/sdk"; export {default as AnthropicAws} from "@anthropic-ai/aws-sdk";',
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  mainFields: ["module", "main"],
  outfile: "server/anthropic.js",
  plugins: [
    {
      name: "api-key-only",
      setup(b) {
        b.onResolve({ filter: /^@aws-sdk\/credential-providers$/ }, () => ({
          path: "blocked",
          namespace: "no-profile",
        }));
        b.onLoad({ filter: /.*/, namespace: "no-profile" }, () => ({
          contents: 'throw new Error("AWS profiles are disabled")',
        }));
      },
    },
  ],
});
