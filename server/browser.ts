import {spawn,type ChildProcess} from "node:child_process";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Safe} from "./state";

export const browserMembers=["close_tab","double_click","file_upload","find","form_input","get_page_text","hold_key","hover","javascript_exec","key","left_click","left_click_drag","left_mouse_down","left_mouse_up","list_tabs","middle_click","mouse_move","navigate","new_tab","read_console","read_network","read_page","right_click","screenshot","scroll","scroll_to","switch_tab","triple_click","type","wait","zoom"];
export const browserSupported=["navigate","get_page_text","screenshot","left_click","right_click","double_click","triple_click","middle_click","mouse_move","hover","type","key","scroll","wait"];
export function toolset(kind:"browser"|"computer",members:string[],supported:string[]){
 return {type:kind+"_toolset_20260801",configs:Object.fromEntries(members.map(k=>[k,{enabled:supported.includes(k)}]))};
}
export function point(a:any){
 const p=a?.target?.coordinate??a?.coordinate;
 if(!Array.isArray(p)||p.length!==2||p.some(x=>!Number.isFinite(x)||x<0||x>32768))throw new Safe("Expected screen coordinates.");
 return p as number[];
}
export function textInput(x:unknown){if(typeof x!=="string"||x.length>20000)throw new Safe("Invalid text input.");return x;}
export async function waitSeconds(x:unknown,signal:AbortSignal){
 const n=Number(x);if(!Number.isFinite(n)||n<0||n>10)throw new Safe("Wait must be between 0 and 10 seconds.");
 const {setTimeout}=await import("node:timers/promises");await setTimeout(n*1000,undefined,{signal});
}
export class Browser {
 private process?:ChildProcess;
 private socket?:WebSocket;
 private directory?:string;
 private sequence=0;
 private pending=new Map<number,{resolve:(v:any)=>void,reject:(e:Error)=>void,timer:ReturnType<typeof setTimeout>}>();
 constructor(private signal:AbortSignal){}
 async start(){
  if(this.socket)return;
  this.signal.throwIfAborted();
  const executable=[process.env.CONSTELLATION_CHROME,"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome","/usr/bin/chromium","/usr/bin/chromium-browser","/usr/bin/google-chrome",
    process.env.PROGRAMFILES&&join(process.env.PROGRAMFILES,"Google/Chrome/Application/chrome.exe")].find(x=>x&&existsSync(x));
  if(!executable)throw new Safe("Install Chrome or Chromium on this host, or set CONSTELLATION_CHROME to its executable.");
  this.directory=mkdtempSync(join(tmpdir(),"constellation-browser-"));
  this.process=spawn(executable,["--headless=new","--remote-debugging-port=0","--remote-debugging-address=127.0.0.1","--no-first-run","--no-default-browser-check","--user-data-dir="+this.directory,"--window-size=1280,800","about:blank"],{stdio:["ignore","ignore","pipe"]});
  this.signal.addEventListener("abort",()=>void this.close(),{once:true});
  const endpoint=await new Promise<string>((resolve,reject)=>{
    let output="";
    const timeout=setTimeout(()=>reject(new Safe("Chrome did not start within 15 seconds.")),15000);
    this.process!.once("error",()=>{clearTimeout(timeout);reject(new Safe("Chrome could not start."));});
    this.process!.once("exit",()=>{clearTimeout(timeout);reject(new Safe("Chrome exited. Check that this host supports Chrome's sandbox."));});
    this.process!.stderr!.on("data",b=>{output=(output+b.toString()).slice(-4000);const m=output.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/[^\s]+)/);if(m){clearTimeout(timeout);resolve(m[1]);}});
  });
  const url=new URL(endpoint);
  const tabs=await(await fetch("http://"+url.host+"/json/list",{signal:this.signal})).json() as any[];
  const tab=tabs.find(x=>x.type==="page");
  if(!tab?.webSocketDebuggerUrl)throw new Safe("Chrome has no automation tab.");
  this.socket=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise<void>((resolve,reject)=>{this.socket!.addEventListener("open",()=>resolve(),{once:true});this.socket!.addEventListener("error",()=>reject(new Safe("Browser connection failed.")),{once:true});});
  this.socket.addEventListener("message",e=>{
   const m=JSON.parse(String(e.data));const p=this.pending.get(m.id);if(!p)return;
   this.pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(new Safe("Browser action failed.")):p.resolve(m.result);
  });
  this.socket.addEventListener("close",()=>this.rejectPending());
  await this.call("Page.enable");
  await this.call("Emulation.setDeviceMetricsOverride",{width:1280,height:800,deviceScaleFactor:1,mobile:false});
 }
 private rejectPending(){for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new Safe("Browser closed."));}this.pending.clear();}
 private call(method:string,params:any={}):Promise<any>{
  this.signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
   const id=++this.sequence,timer=setTimeout(()=>{this.pending.delete(id);reject(new Safe("Browser action timed out."));},15000);
   this.pending.set(id,{resolve,reject,timer});
   this.socket!.send(JSON.stringify({id,method,params}));
  });
 }
 async run(name:string,a:any){
  if(!browserSupported.includes(name))throw new Safe("Unsupported browser action.");
  await this.start();
  if(name==="wait"){await waitSeconds(a.duration,this.signal);return "OK";}
  if(a.tab_id)throw new Safe("This automation browser has one active tab. Omit tab_id.");
  if(name==="navigate"){
   const url=new URL(textInput(a.url));if(!["https:","http:"].includes(url.protocol)||url.username||url.password)throw new Safe("Use an HTTP or HTTPS URL without credentials.");
   const result=await this.call("Page.navigate",{url:url.href});if(result.errorText)throw new Safe("Page navigation failed.");
   return "Navigation started. Take a screenshot or read page text to check progress.";
  }
  if(name==="get_page_text"){const r=await this.call("Runtime.evaluate",{expression:"document.body?.innerText || ''",returnByValue:true});return String(r.result?.value??"").slice(0,60000);}
  if(name==="screenshot"){const r=await this.call("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});return [{type:"image",source:{type:"base64",media_type:"image/png",data:r.data}}];}
  if(name==="type"){await this.call("Input.insertText",{text:textInput(a.text)});return "OK";}
  if(name==="key"){
   const aliases:Record<string,string>={Return:"Enter",Esc:"Escape",BackSpace:"Backspace",space:" "};
   const parts=textInput(a.text).split("+"),key=aliases[parts.at(-1)!]??parts.at(-1)!;
   const modifiers=parts.slice(0,-1).reduce((n,k)=>n|({ctrl:2,Control:2,alt:1,Alt:1,shift:8,Shift:8,super:4,Meta:4}[k]??0),0);
   const code:Record<string,number>={Enter:13,Tab:9,Escape:27,Backspace:8,Delete:46,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40};
   if(key.length!==1&&!(key in code))throw new Safe("Unsupported key. Use text entry or a standard navigation key.");
   for(const type of ["keyDown","keyUp"])await this.call("Input.dispatchKeyEvent",{type,key,modifiers,windowsVirtualKeyCode:code[key]??key.toUpperCase().charCodeAt(0)});
   return "OK";
  }
  const [x,y]=point(a);
  if(x>=1280||y>=800)throw new Safe("Coordinates must be inside the 1280 by 800 viewport.");
  if(name==="scroll"){
   const amount=Number(a.scroll_amount??3);if(!Number.isInteger(amount)||amount<1||amount>10)throw new Safe("Invalid scroll amount.");
   const vector:Record<string,number[]>={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]};
   const d=vector[a.scroll_direction];if(!d)throw new Safe("Invalid scroll direction.");
   await this.call("Input.dispatchMouseEvent",{type:"mouseWheel",x,y,deltaX:d[0]*amount*100,deltaY:d[1]*amount*100});return "OK";
  }
  if(["mouse_move","hover"].includes(name)){await this.call("Input.dispatchMouseEvent",{type:"mouseMoved",x,y});return "OK";}
  const button=name==="right_click"?"right":name==="middle_click"?"middle":"left",count=name==="triple_click"?3:name==="double_click"?2:1;
  for(let i=1;i<=count;i++)for(const type of ["mousePressed","mouseReleased"])await this.call("Input.dispatchMouseEvent",{type,x,y,button,clickCount:i});
  return "OK";
 }
 async close(){
  this.socket?.close();this.socket=undefined;this.rejectPending();
  const child=this.process;this.process=undefined;
  if(child&&child.exitCode===null){child.kill();await new Promise<void>(r=>{const t=setTimeout(()=>{child.kill("SIGKILL");r();},1500);child.once("exit",()=>{clearTimeout(t);r();});});}
  if(this.directory){rmSync(this.directory,{recursive:true,force:true,maxRetries:2});this.directory=undefined;}
 }
}
