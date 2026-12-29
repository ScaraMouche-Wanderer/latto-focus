import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn, execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const dir=path.dirname(fileURLToPath(import.meta.url));
const browserBinary=process.env.LATTO_TEST_BROWSER || '/usr/bin/chromium';
if (!['/usr/bin/chromium','/usr/bin/brave'].includes(browserBinary)) throw new Error('Unsupported test browser');
const reportPrefix=browserBinary.endsWith('/brave')?'brave-':'';
const root=path.dirname(dir), profile=fs.mkdtempSync(path.join(os.tmpdir(),'latto-focus-check-'));
const source=fs.readFileSync(path.join(root,'extension/override.js'),'utf8');
const checks=[], observations={};
observations.browser=browserBinary;
const receivedFocusEvents=[];
const production=process.argv.includes('--production');
const testExtension=production?path.join(root,'extension'):path.join(profile,'extension-fixture');
if(!production)
fs.cpSync(path.join(root,'extension'),testExtension,{recursive:true});
const productionManifest=JSON.parse(fs.readFileSync(path.join(testExtension,'manifest.json'),'utf8'));
if(!production)
fs.writeFileSync(path.join(testExtension,'manifest.json'),JSON.stringify({...productionManifest,host_permissions:['http://127.0.0.1/*']}));
observations.testOnlyPermission=production?'None. Actual production manifest; real kernel keyboard shortcut grants activeTab.':'The isolated test copy grants loopback access to exercise chrome.scripting without a toolbar gesture. Production has activeTab+scripting only.';
const shellState=()=>JSON.parse(execFileSync('/usr/bin/python',[`${os.homedir()}/.local/share/latto-permanent/overlay-focus-fix-20261028-013210/tests/shell-state.py`,'0'],{encoding:'utf8'}));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function check(name,pass){checks.push({name,pass:!!pass});if(!pass)throw new Error(name);}
async function wait(test,label){for(let i=0;i<60;i++){const r=await test();if(r)return r;await delay(100);}throw new Error(label);}
const html=`<!doctype html><title>Local Latto Focus verification</title><style>body{background:#f3f4ef;color:#18352b;font:20px system-ui;padding:80px}input{padding:12px;margin:12px}</style><h1>Local focus verification</h1><input id="one"><input id="two"><iframe src="/frame"></iframe><script>window.probe={early:0,fields:0,measure:false};window.nativeDescriptors=Object.fromEntries(['hasFocus','hidden','visibilityState'].map(k=>[k,Object.getOwnPropertyDescriptor(Document.prototype,k)]));window.nativeFocus=Document.prototype.hasFocus;window.addEventListener('blur',event=>{probe.early++;if(probe.measure && event.target===window)navigator.sendBeacon('/focus-event',JSON.stringify({event:'blur',trusted:event.isTrusted,nativeFocus:nativeFocus.call(document),reportedFocus:document.hasFocus()}));},true);for(const x of document.querySelectorAll('input'))x.addEventListener('blur',()=>probe.fields++);</script>`;
const server=http.createServer((req,res)=>{
 if(req.method==='POST'&&req.url==='/focus-event'){
  let data='';req.on('data',chunk=>{data+=chunk;if(data.length>2048)req.destroy();});
  req.on('end',()=>{try{receivedFocusEvents.push(JSON.parse(data));res.writeHead(204);res.end();}catch{res.writeHead(400);res.end();}});return;
 }
 res.setHeader('Content-Type','text/html');res.end(req.url==='/frame'?'<title>Other frame</title><p>Local frame</p>':html);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url=`http://127.0.0.1:${server.address().port}/`;
// localhost resolves both families; use the same listener through 127.0.0.1
// with a distinct host name for the cross-origin iframe.
const sockets=[];
async function connect(wsurl){
 const ws=new WebSocket(wsurl);sockets.push(ws);
 await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
 let seq=0;const pending=new Map();
 ws.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(new Error(p.method+': '+JSON.stringify(m.error))):p.resolve(m.result);}};
 return (method,params={})=>new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(new Error(method+' timeout'));},5000);pending.set(id,{resolve,reject,timer,method});ws.send(JSON.stringify({id,method,params}));});
}
let browser,send,evaluate,browserSend;
try{
 browser=spawn(browserBinary,[`--user-data-dir=${profile}`,`--load-extension=${testExtension}`,'--ozone-platform=x11','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-sync','--disable-component-update','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',url],{stdio:'ignore'});
 const port=await wait(()=>{try{return Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);}catch{return 0;}},'debugger start');
 const targets=async()=>await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();
 browserSend=await connect((await(await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
 const page=await wait(async()=>(await targets()).find(t=>t.type==='page'&&t.url===url),'fixture');
 send=await connect(page.webSocketDebuggerUrl);
 evaluate=async expr=>{let r;try{r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});}catch(e){throw new Error('Fixture expression '+expr+': '+e.message);}if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 await wait(()=>evaluate('typeof nativeDescriptors !== "undefined"'),'fixture scripts');
 const worker=await wait(async()=>(await targets()).find(t=>t.type==='service_worker'&&t.url.startsWith('chrome-extension://')&&t.url.endsWith('/background.js')),'extension worker');
 observations.extensionId=new URL(worker.url).host;
 const sw=await connect(worker.webSocketDebuggerUrl);
 async function workerEval(expr){let r;try{r=await sw('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});}catch(e){throw new Error('Worker expression '+expr+': '+e.message);}if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
 check('extension-loaded',!!worker);
 observations.permissions=await workerEval('chrome.permissions.getAll()');
 check('production-permissions-limited-to-active-tab',JSON.stringify(productionManifest.permissions.slice().sort())===JSON.stringify(['activeTab','scripting'])&&!(productionManifest.host_permissions||[]).length);
 check('host-permissions-match-scope',JSON.stringify(observations.permissions.origins)===JSON.stringify(production?[]:['http://127.0.0.1/*']));
 await send('Page.bringToFront');await delay(200);
 observations.shortcuts=await workerEval('chrome.commands.getAll()');
 check('browser-shortcut-registered',observations.shortcuts.some(c=>c.name==='toggle-focus'&&['Alt+Shift+F','Shift+Alt+F'].includes(c.shortcut)));
 if(production){
  await wait(()=>shellState().foreground?.pid===browser.pid,'test browser owns real focus');
  execFileSync('ydotool',['key','56:1','42:1','33:1','33:0','42:0','56:0'],{env:{...process.env,YDOTOOL_SOCKET:`/run/user/${process.getuid()}/.ydotool_socket`},stdio:'ignore'});
  await wait(()=>evaluate('!!window[Symbol.for("latto.focusOverride.v1")]?.active'),'real keyboard command activation');
  check('real-shortcut-grants-activeTab-and-enables-override',true);
 }
 const tabId=await workerEval(`chrome.tabs.query({url:${JSON.stringify(url)}}).then(t=>t[0].id)`);
 const invoke=op=>workerEval(`apply(${tabId},${JSON.stringify(op)})`);
 if(!production)await invoke('toggle');
 check('badge-confirms-enabled',await workerEval(`chrome.action.getBadgeText({tabId:${tabId}})`) === 'ON');
 check('page-api-overrides',await evaluate('document.hasFocus() && !document.hidden && document.visibilityState === "visible"'));
 check('invalid-receiver-stays-invalid',await evaluate('(()=>{try{Document.prototype.hasFocus.call({});return false}catch{return true}})()'));
 check('field-focus-events-preserved',await evaluate('document.getElementById("one").focus();document.getElementById("two").focus();probe.fields===1'));
 check('child-frame-not-patched',await evaluate('!frames[0][Symbol.for("latto.focusOverride.v1")] && frames[0].Document.prototype.hasFocus.toString().includes("[native code]")'));
 const ipc=(...args)=>execFileSync('qs',['-p',`${os.homedir()}/Apps/Latto`,'ipc','call','island',...args],{encoding:'utf8',timeout:4000});
 await evaluate('probe.early=0;probe.measure=true;true');
 ipc('open','media');await delay(400);ipc('keyboard','true');
 await wait(()=>shellState().windows.some(w=>w.focused),'actual Latto focus');
 observations.whileLattoFocused=await evaluate('({reported:document.hasFocus(),native:nativeFocus.call(document),hidden:document.hidden,visibility:document.visibilityState,earlyBlur:probe.early})');
 check('latto-really-owns-compositor-focus',shellState().windows.some(w=>w.focused));
 check('browser-reports-focus-despite-real-handoff',observations.whileLattoFocused.reported&&!observations.whileLattoFocused.native);
 observations.earlyListenerLimitation=observations.whileLattoFocused.earlyBlur;
 await wait(()=>receivedFocusEvents.length>0,'local detector received focus event');
 observations.serverDetectedHandoff=receivedFocusEvents.slice();
 check('local-server-detected-real-focus-loss',receivedFocusEvents.some(e=>e.trusted&&e.nativeFocus===false&&e.reportedFocus===true));
 await evaluate('probe.measure=false;true');
 await invoke('disable');
 check('disable-restores-native-unfocused-state',await evaluate('document.hasFocus() === false'));
 check('original-descriptors-restored',await evaluate("['hasFocus','hidden','visibilityState'].every(k=>{let a=nativeDescriptors[k],b=Object.getOwnPropertyDescriptor(Document.prototype,k);return ['value','get','set','writable','enumerable','configurable'].every(x=>a[x]===b[x])})"));
 ipc('close');await delay(400);
 await invoke('enable');await invoke('enable');await invoke('disable');
 check('repeat-toggle-is-idempotent',!(await invoke('state')).active);
 await invoke('enable');
 const second=await browserSend('Target.createTarget',{url:url+'second'});
 const secondPage=await wait(async()=>(await targets()).find(t=>t.id===second.targetId),'second tab');
 const secondSend=await connect(secondPage.webSocketDebuggerUrl);
 const secondState=await secondSend('Runtime.evaluate',{expression:'!window[Symbol.for("latto.focusOverride.v1")] && Document.prototype.hasFocus.toString().includes("[native code]")',returnByValue:true});
 check('other-tab-not-patched',secondState.result.value);
 await browserSend('Target.closeTarget',{targetId:second.targetId});
 await evaluate('window.laterOverride=()=>false;Object.defineProperty(Document.prototype,"hasFocus",{value:laterOverride,configurable:true});true');
 check('page-mutation-invalidates-active-status',!(await invoke('state')).active);
 await invoke('disable');
 check('later-page-modification-preserved',await evaluate('Document.prototype.hasFocus===laterOverride'));
 await send('Page.reload');await wait(()=>evaluate('typeof nativeDescriptors !== "undefined"'),'reload');await delay(200);
 check('reload-resets-state',!(await invoke('state')).active);
 check('reload-clears-badge',await workerEval(`chrome.action.getBadgeText({tabId:${tabId}})`) === '');
 await evaluate('Object.defineProperty(Document.prototype,"hidden",{...Object.getOwnPropertyDescriptor(Document.prototype,"hidden"),configurable:false});true');
 const fail=await workerEval(`apply(${tabId},'enable').then(()=>false,()=>true)`);
 check('conflicting-page-property-fails-cleanly',fail);
 check('partial-installation-rolls-back',await evaluate('Document.prototype.hasFocus===nativeDescriptors.hasFocus.value&&!window[Symbol.for("latto.focusOverride.v1")]'));
 console.log('PASS',checks.length,'extension and native focus checks. Early observer events:',observations.earlyListenerLimitation);
}finally{
 try{execFileSync('qs',['-p',`${os.homedir()}/Apps/Latto`,'ipc','call','island','close'],{timeout:3000,stdio:'ignore'});}catch{}
 fs.writeFileSync(path.join(dir,reportPrefix+(production?'production-results.json':'results.json')),JSON.stringify({checks,observations},null,2)+'\n');
 if(browserSend)await browserSend('Browser.close').catch(()=>{});
 for(const ws of sockets)ws.close();
 if(browser&&browser.exitCode===null){browser.kill('SIGTERM');await delay(400);if(browser.exitCode===null)browser.kill('SIGKILL');}
 await new Promise(r=>server.close(r));
 fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
