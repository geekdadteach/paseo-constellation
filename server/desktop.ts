import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mkdirSync,writeFileSync,readFileSync,existsSync,mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createHash} from "node:crypto";
import {Safe,root} from "./state";
import {point,textInput,waitSeconds,toolset} from "./browser";
const exec=promisify(execFile);
export const computerMembers=["cursor_position","double_click","hold_key","key","left_click","left_click_drag","left_mouse_down","left_mouse_up","middle_click","mouse_move","right_click","screenshot","scroll","triple_click","type","wait","zoom"];
export const computerSupported=["cursor_position","double_click","key","left_click","middle_click","mouse_move","right_click","screenshot","scroll","triple_click","type","wait"];
export const desktopDefinition=()=>toolset("computer",computerMembers,computerSupported);
const swift=String.raw`
import AppKit
import ApplicationServices
let a = try JSONSerialization.jsonObject(with: Data(CommandLine.arguments[1].utf8)) as! [String:Any]
let name = a["name"] as! String
let input = a["input"] as! [String:Any]
let bounds = CGDisplayBounds(CGMainDisplayID())
func fail(_ s:String) -> Never { FileHandle.standardError.write(Data(s.utf8)); exit(1) }
func output(_ s:String) {print(s)}
if name == "bounds" {output("\(Int(bounds.width)) \(Int(bounds.height))");exit(0)}
if name == "cursor_position" {
 let p=CGEvent(source:nil)!.location;output("\(Int(p.x)) \(Int(p.y))");exit(0)
}
guard AXIsProcessTrusted() else {fail("Grant Accessibility access to Paseo in System Settings.")}
if name == "type" {
 var chars=Array((input["text"] as! String).utf16)
 let down=CGEvent(keyboardEventSource:nil,virtualKey:0,keyDown:true)!
 let up=CGEvent(keyboardEventSource:nil,virtualKey:0,keyDown:false)!
 down.keyboardSetUnicodeString(stringLength:chars.count,unicodeString:&chars)
 up.keyboardSetUnicodeString(stringLength:chars.count,unicodeString:&chars)
 down.post(tap:.cghidEventTap);up.post(tap:.cghidEventTap)
} else if name == "key" {
 var parts=(input["text"] as! String).components(separatedBy:"+")
 let last=parts.removeLast()
 let keys:[String:CGKeyCode]=["Return":36,"Enter":36,"Tab":48,"Escape":53,"Esc":53,"BackSpace":51,"Backspace":51,"Delete":117,"Left":123,"ArrowLeft":123,"Right":124,"ArrowRight":124,"Down":125,"ArrowDown":125,"Up":126,"ArrowUp":126,"space":49,"a":0,"c":8,"v":9,"x":7,"z":6,"l":37,"w":13,"r":15,"t":17,"f":3]
 guard let code=keys[last] else {fail("Unsupported key. Use text entry or a navigation key.")}
 var flags:CGEventFlags=[]
 for p in parts {switch p.lowercased(){case "cmd","command","super","meta":flags.insert(.maskCommand);case "ctrl","control":flags.insert(.maskControl);case "alt","option":flags.insert(.maskAlternate);case "shift":flags.insert(.maskShift);default:fail("Unknown modifier.")}}
 for down in [true,false]{let event=CGEvent(keyboardEventSource:nil,virtualKey:code,keyDown:down)!;event.flags=flags;event.post(tap:.cghidEventTap)}
} else if name == "scroll" {
 let amount=input["scroll_amount"] as! Int
 let dir=input["scroll_direction"] as! String
 let vertical=dir=="up" ? amount : dir=="down" ? -amount : 0
 let horizontal=dir=="left" ? amount : dir=="right" ? -amount : 0
 CGEvent(scrollWheelEvent2Source:nil,units:.line,wheelCount:2,wheel1:Int32(vertical),wheel2:Int32(horizontal),wheel3:0)?.post(tap:.cghidEventTap)
} else {
 let coordinate=input["coordinate"] as! [Double]
 let p=CGPoint(x:coordinate[0],y:coordinate[1])
 guard bounds.contains(p) else {fail("Coordinates outside the main screen.")}
 if name == "mouse_move" {CGEvent(mouseEventSource:nil,mouseType:.mouseMoved,mouseCursorPosition:p,mouseButton:.left)?.post(tap:.cghidEventTap)}
 else{
 let button:CGMouseButton=name=="right_click" ? .right : name=="middle_click" ? .center : .left
 let down:CGEventType=button == .right ? .rightMouseDown : button == .center ? .otherMouseDown : .leftMouseDown
 let up:CGEventType=button == .right ? .rightMouseUp : button == .center ? .otherMouseUp : .leftMouseUp
 let count=name=="double_click" ? 2 : name=="triple_click" ? 3 : 1
 for i in 1...count {for type in [down,up]{let event=CGEvent(mouseEventSource:nil,mouseType:type,mouseCursorPosition:p,mouseButton:button)!;event.setIntegerValueField(.mouseEventClickState,value:Int64(i));event.post(tap:.cghidEventTap)}}
 }
}
output("OK")
`;
let compiling:Promise<string>|undefined;
async function helper(signal:AbortSignal){
 const dir=join(root,"desktop-helper");mkdirSync(dir,{recursive:true,mode:0o700});
 const file=join(dir,"desktop-"+createHash("sha256").update(swift).digest("hex").slice(0,16));
 if(existsSync(file))return file;
 compiling??=(async()=>{writeFileSync(file+".swift",swift,{mode:0o600});await exec("/usr/bin/xcrun",["swiftc",file+".swift","-o",file],{signal,timeout:60000,maxBuffer:50000});return file;})().finally(()=>{compiling=undefined;});
 return compiling;
}
export async function desktop(name:string,a:any,signal:AbortSignal){
 if(!computerSupported.includes(name))throw new Safe("Unsupported desktop action.");
 if(name==="wait"){await waitSeconds(a.duration,signal);return "OK";}
 if(!["darwin","linux"].includes(process.platform))throw new Safe("Desktop control currently supports macOS and Linux X11.");
 const input={...a};
 if(["type","key"].includes(name))input.text=textInput(a.text);
 if(["mouse_move","left_click","right_click","middle_click","double_click","triple_click"].includes(name))input.coordinate=point(a);
 if(name==="scroll"){
  input.scroll_amount=Number(a.scroll_amount??3);
  if(!Number.isInteger(input.scroll_amount)||input.scroll_amount<1||input.scroll_amount>10||!["up","down","left","right"].includes(a.scroll_direction))throw new Safe("Invalid scrolling parameters.");
 }
 const command=async(file:string,args:string[])=>exec(file,args,{signal,timeout:15000,maxBuffer:100000});
 try{
  if(name==="screenshot"){
   const directory=mkdtempSync(join(tmpdir(),"constellation-screen-")),file=join(directory,"screen.png");
   try{
    if(process.platform==="darwin"){
     const binary=await helper(signal),size=(await command(binary,[JSON.stringify({name:"bounds",input:{}})])).stdout.trim().split(" ");
     await command("/usr/sbin/screencapture",["-x","-m",file]);
     await command("/usr/bin/sips",["-z",size[1],size[0],file]);
    }else{await command("import",["-window","root",file]);}
    const bytes=readFileSync(file);if(bytes.length>10000000)throw new Safe("Screenshot is too large.");
    return [{type:"image",source:{type:"base64",media_type:"image/png",data:bytes.toString("base64")}}];
   }finally{rmSync(directory,{recursive:true,force:true});}
  }
  if(process.platform==="darwin")return (await command(await helper(signal),[JSON.stringify({name,input})])).stdout.trim();
  if(!process.env.DISPLAY)throw new Safe("Desktop control needs an X11 DISPLAY.");
  if(name==="cursor_position")return (await command("xdotool",["getmouselocation","--shell"])).stdout;
  if(name==="type")await command("xdotool",["type","--clearmodifiers","--",input.text]);
  else if(name==="key")await command("xdotool",["key","--clearmodifiers","--",input.text]);
  else if(name==="scroll")await command("xdotool",["click","--repeat",String(input.scroll_amount),String({up:4,down:5,left:6,right:7}[input.scroll_direction as "up"])]);
  else{
   const [x,y]=input.coordinate;await command("xdotool",["mousemove",String(x),String(y)]);
   if(name!=="mouse_move")await command("xdotool",["click","--repeat",String(name==="double_click"?2:name==="triple_click"?3:1),String(name==="right_click"?3:name==="middle_click"?2:1)]);
  }
  return "OK";
 }catch(e){
  if(signal.aborted)throw signal.reason;
  if(e instanceof Safe)throw e;
  throw new Safe(process.platform==="darwin"?"Desktop action failed. Check Xcode command-line tools, Screen Recording and Accessibility permission for Paseo.":"Desktop action failed. Check X11, xdotool and ImageMagick on this host.");
 }
}
