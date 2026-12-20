import {z} from "zod";
export const advanced = z.object({
  codeExecution:z.boolean().default(false),
  skills:z.enum(["off","documents","pptx","xlsx","docx","pdf"]).default("off"),
  browser:z.boolean().default(false),
  computer:z.boolean().default(false),
  countTokens:z.boolean().default(false),
  fast:z.boolean().default(false),
  contextPolicy:z.enum(["off","tools","thinking","both"]).default("off"),
  compactAt:z.enum(["100000","150000","250000"]).default("150000"),
});
export type Advanced=z.infer<typeof advanced>;
export const advancedToggles = {
  codeExecution:{label:"Hosted code execution",description:"Run Python and Bash on the provider's servers. Files and results go to that provider. Extra service charges may apply."},
  browser:{label:"Automation browser",description:"Operate a separate Chrome browser on this host. Each action requires approval. Page text and screenshots go to the selected provider. Requires Chrome or Chromium."},
  computer:{label:"Control this desktop",description:"Operate this host's real desktop after action approval. Screenshots may include private windows. macOS needs Screen Recording and Accessibility permissions. Linux needs X11, xdotool and ImageMagick."},
  countTokens:{label:"Count input before sending",description:"Ask the selected provider to count the complete input, then show the count for approval before inference. Counting itself sends the input to the provider. Output length and final cost remain unknown."},
  fast:{label:"Fast mode (higher price)",description:"Use faster inference on supported direct Anthropic models. AWS does not offer this mode. Capacity errors stop the request. Standard token-price estimates do not apply."},
};
export const advancedSelects = [
  {key:"skills",label:"Hosted Agent Skills",description:"Load Anthropic's document skills into hosted code execution. Selecting a skill also enables hosted execution. Generated files are downloaded to this workspace.",
    defaultValue:"off",choices:[
      {value:"off",label:"Off",description:"Do not load document skills."},
      {value:"documents",label:"All document skills",description:"PowerPoint, Excel, Word and PDF."},
      ...["pptx","xlsx","docx","pdf"].map(value=>({value,label:({pptx:"PowerPoint",xlsx:"Excel",docx:"Word",pdf:"PDF"} as any)[value],description:"Load only this document skill."}))]},
  {key:"contextPolicy",label:"Clear older context",description:"Remove older tool outputs or reasoning from the provider's context. Original local history is retained. Clearing can reduce recall and invalidate cached input.",
    defaultValue:"off",choices:[
      {value:"off",label:"Keep context",description:"Do not request context clearing."},
      {value:"tools",label:"Clear older tool results",description:"At 50,000 input tokens, keep the five latest tool uses."},
      {value:"thinking",label:"Clear older reasoning",description:"Keep reasoning for the two latest assistant turns."},
      {value:"both",label:"Clear both",description:"Apply both clearing rules."}]},
  {key:"compactAt",label:"Automatic summary threshold",description:"Used when automatic summaries are enabled. Summarization consumes tokens and can lose details.",
    defaultValue:"150000",choices:["100000","150000","250000"].map(value=>({value,label:Number(value).toLocaleString("en-US")+" tokens",description:"Request a summary when input reaches this threshold."}))},
];
