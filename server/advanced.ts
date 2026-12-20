import {advanced,type Advanced} from "../shared/advanced";
import {Safe} from "./state";
export function options(value:unknown):Advanced{return advanced.parse(value??{});}
export function extend(body:any, o:Advanced,v:string,model:string,beta:string[],container?:string) {
 if(o.fast){
   if(v!=="anthropic"||!/^claude-(opus-5-5|fable-5-2|mythos-5-2)$/.test(model))throw new Safe("Fast mode requires a supported direct Anthropic model. Choose Opus 5.5 or Fable 5.2, or turn Fast mode off.");
   body.speed="fast";
   beta.push("fast-mode-2026-02-01");
 }
 if(o.codeExecution||o.skills!=="off"){
   body.tools.push({type:"code_execution_20260521",name:"code_execution"});
   const skills=o.skills==="off"?[]:o.skills==="documents"?["pptx","xlsx","docx","pdf"]:[o.skills];
   body.container={...(container?{id:container}:{}),...(skills.length?{skills:skills.map(skill_id=>({type:"anthropic",skill_id,version:"latest"}))}:{})};
 }
 const edits:any[]=[];
 if(["thinking","both"].includes(o.contextPolicy))edits.push({type:"clear_thinking_20251015",keep:{type:"thinking_turns",value:2}});
 if(["tools","both"].includes(o.contextPolicy))edits.push({type:"clear_tool_uses_20250919",trigger:{type:"input_tokens",value:50000},keep:{type:"tool_uses",value:5}});
 if(edits.length){beta.push("context-management-2025-06-27");body.context_management={edits:[...edits,...(body.context_management?.edits??[])]};}
 const compact=body.context_management?.edits?.find((e:any)=>e.type==="compact_20260112");
 if(compact)compact.trigger={type:"input_tokens",value:Number(o.compactAt)};
}
export function countBody(body:any){
 const {max_tokens: _unused, ...rest} = body;
 return rest;
}
export function resources(value:any):{files:string[],containers:string[]}{
 const files=new Set<string>(),containers=new Set<string>();
 function walk(x:any){
  if(!x||typeof x!=="object")return;
  if(typeof x.file_id==="string"&&/^file_[\w-]+$/.test(x.file_id))files.add(x.file_id);
  if(x.container?.id&&/^container_[\w-]+$/.test(x.container.id))containers.add(x.container.id);
  for(const val of Object.values(x))if(typeof val==="object")walk(val);
 }
 walk(value);return{files:[...files],containers:[...containers]};
}
