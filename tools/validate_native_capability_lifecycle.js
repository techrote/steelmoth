'use strict';
// Executes production startup functions and lifecycle classes with deterministic
// API fakes. This is mandatory error/ownership behavior, never browser support.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=process.argv[2]?path.resolve(process.argv[2]):path.join(__dirname,'..');
const Device=require(path.join(root,'engine/webgpu_device.js'));
const Runtime=require(path.join(root,'engine/backend_runtime.js'));
const source=fs.readFileSync(path.join(root,'engine/game.js'),'utf8');
const start=source.indexOf('function acquireWebGL2Context('),end=source.indexOf('class GLRenderer{');
assert(start>=0&&end>start,'ordinary-game startup capability functions exist');
const Startup=new Function(source.slice(start,end)+'\nreturn{acquireWebGL2Context,startupFailureRecord,showStartupFailure};')();
let checks=0;
function check(value,label){assert.ok(value,label);checks++}
function equal(a,b,label){assert.deepEqual(a,b,label);checks++}
function deferred(){let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j});return{promise,resolve,reject}}
async function until(predicate){for(let i=0;i<60;i++){if(predicate())return;await Promise.resolve()}throw new Error('test did not reach deferred stage')}
function environment(block=''){
  const gate=deferred(),loss=deferred(),calls={adapter:[],device:0,configure:0,pop:0,destroy:0,unconfigure:0,info:0};
  let entered=false;
  const stage=async(name,value)=>{if(block===name){entered=true;await gate.promise}return value};
  const device={lost:loss.promise,queue:{},addEventListener(){},pushErrorScope(){},async popErrorScope(){calls.pop++;return stage('configure',null)},destroy(){calls.destroy++}};
  const adapter={features:new Set(['timestamp-query']),limits:{maxTextureDimension2D:8192},async requestAdapterInfo(){calls.info++;return stage('info',{vendor:'test',device:'CPU fake'})},async requestDevice(){calls.device++;return stage('device',device)}};
  const gpu={async requestAdapter(options){calls.adapter.push(options);return stage(options.forceFallbackAdapter?'fallback':'adapter',block==='fallback'&&!options.forceFallbackAdapter?null:adapter)},getPreferredCanvasFormat(){return'bgra8unorm'}};
  const context={configure(){calls.configure++},unconfigure(){calls.unconfigure++}},canvas={width:4,height:4,getContext:()=>context};
  return{gate,calls,device,adapter,gpu,context,canvas,navigatorRef:{gpu},entered:()=>entered};
}
function contextFixture(result,error=null){
  let handler=null;const calls=[];
  return{calls,canvas:{addEventListener(name,fn){calls.push(['add',name]);handler=fn},removeEventListener(name,fn){calls.push(['remove',name,fn===handler]);handler=null},getContext(name,options){calls.push(['get',name,options]);handler?.({statusMessage:'AllowWebgl2:false restricts context creation on this system.'});if(error)throw error;return result}}};
}
function testStartupClassification(){
  const handle={},ok=contextFixture(handle);equal(Startup.acquireWebGL2Context(ok.canvas),handle,'context handle unchanged');equal(ok.calls[1][2],{alpha:false,antialias:false,premultipliedAlpha:false,powerPreference:'high-performance'},'ordinary context attributes unchanged');equal(ok.calls.at(-1),['remove','webglcontextcreationerror',true],'listener retired after success');
  const missing=contextFixture(null);let capability;
  try{Startup.acquireWebGL2Context(missing.canvas)}catch(error){capability=error}
  equal(capability.code,'WEBGL2_CONTEXT_UNAVAILABLE','only null context is unavailable');equal(missing.calls.at(-1),['remove','webglcontextcreationerror',true],'listener retired after unavailable');
  const record=Startup.startupFailureRecord(capability,{protocol:'http:'});equal(record.kind,'capability-unavailable');equal(record.contextCreationMessages,['AllowWebgl2:false restricts context creation on this system.']);check(!record.help.includes('file://'),'HTTP startup must not blame local-file protocol');check(record.help.includes('Both renderer choices'),'bootstrap dependency disclosed');equal(record.gameplayStarted,false);equal(record.nativePresentationObserved,false);
  const thrown=new Error('context internal application fault'),bad=contextFixture(null,thrown);assert.throws(()=>Startup.acquireWebGL2Context(bad.canvas),error=>error===thrown);checks++;equal(bad.calls.at(-1),['remove','webglcontextcreationerror',true]);
  for(const error of [thrown,new Error('WGSL pipeline: no WebGPU adapter mentioned in source'),new Error('asset request failed'),Object.assign(new Error('spoofed generic failure'),{code:'WEBGL2_CONTEXT_UNAVAILABLE'})]){
    equal(Startup.startupFailureRecord(error,{protocol:'https:'}).kind,'application-error','non-capability error stays application failure');
  }
  check(Startup.startupFailureRecord(new Error('fetch failed'),{protocol:'file:'}).help.includes('file://'),'file entry gets actual launcher instruction');
  return capability;
}
function testStartupScreen(capability){
  const elements=[];function element(tag){const e={tag,style:{},children:[],dataset:{},attributes:{},textContent:'',setAttribute(k,v){this.attributes[k]=v},append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}};Object.defineProperty(e,'innerHTML',{set(){throw new Error('error detail must never be interpreted as markup')}});elements.push(e);return e}
  const body=element('body'),target={document:{body,createElement:element},location:{protocol:'https:'},steelMothBackendRuntime:{close(){target.closes=(target.closes||0)+1}}};
  capability.message='<img src=x onerror=alert(1)> unavailable';
  const record=Startup.showStartupFailure(capability,target);equal(target.closes,1,'partial native resources retired');equal(target.steelMothStartupFailure,record);equal(body.dataset,{ready:'0',startupState:'unsupported'});equal(body.children[0].attributes.role,'alert');check(elements.some(e=>e.tag==='p'&&e.textContent===capability.message),'error rendered through literal textContent');check(elements.some(e=>e.tag==='pre'&&e.textContent.includes(capability.message)&&e.textContent.includes('AllowWebgl2:false')),'Firefox message and stack both retained');
  const target2={steelMothStartupFailure:record,navigator:{gpu:{requestAdapter(){throw new Error('late startup must not request an adapter')}}}};
  equal(Runtime.install(target2),null,'asynchronously loaded runtime cannot start after ordinary bootstrap failure');check(!target2.steelMothBackendRuntime,'unsupported document has no fictitious ready runtime');
}
async function testCancelledAcquisitions(){
  for(const stage of ['adapter','fallback','info','device','configure']){
    for(const replacement of [false,true]){
      const old=environment(stage),manager=new Device.WebGPUDeviceManager({navigatorRef:old.navigatorRef});
      const pending=manager.initialize({canvas:old.canvas});const rejection=assert.rejects(pending,error=>error.name==='AbortError'&&error.code==='WEBGPU_INITIALIZATION_CANCELLED');
      await until(old.entered);manager.close();let next;
      if(replacement){next=environment();await manager.initialize({canvas:next.canvas,navigatorRef:next.navigatorRef})}
      const before=JSON.stringify(manager.diagnostics());old.gate.resolve();await rejection;checks++;
      equal(JSON.stringify(manager.diagnostics()),before,stage+' obsolete completion cannot change current diagnostics');
      equal(manager.status,replacement?'ready':'closed',stage+' old completion cannot revive or demote');
      if(stage==='adapter'||stage==='fallback'||stage==='info')equal(old.calls.device,0,stage+' cancellation must not request a late device');
      else equal(old.calls.destroy,1,stage+' old device retired exactly once');
      if(stage!=='configure')equal(old.calls.configure,0,stage+' canceled initialization cannot configure a canvas');
      if(replacement){equal(manager.device,next.device,'replacement device remains owned');equal(next.calls.destroy,0,'obsolete work cannot destroy replacement');manager.close()}
    }
  }
}
async function testTypedUnavailabilityAndFallback(){
  for(const [navigatorRef,code] of [[{},'WEBGPU_API_UNAVAILABLE'],[{gpu:{requestAdapter:async()=>null}},'WEBGPU_ADAPTER_UNAVAILABLE']]){
    const manager=new Device.WebGPUDeviceManager({navigatorRef});await assert.rejects(manager.initialize({canvas:{}}),error=>error.code===code);checks++;equal(manager.diagnostics().lastError.code,code);equal(manager.diagnostics().lastError.capabilityUnavailable,true);
    const runtime=new Runtime.BackendRuntime({root:{},navigatorRef,storage:{},locationRef:{},documentRef:null,canvasFactory:()=>({})});
    const result=await runtime.select('webgpu',{persist:false});equal(result.presentationBackend,'webgl2');equal(result.status,'fallback');equal(result.lastError.code,code);equal(result.lastError.capabilityUnavailable,true);runtime.close();
  }
  const env=environment();env.adapter.requestDevice=async()=>{throw new Error('pipeline failure says no WebGPU adapter but is not unavailability')};const manager=new Device.WebGPUDeviceManager({navigatorRef:env.navigatorRef});await assert.rejects(manager.initialize({canvas:env.canvas}),/pipeline failure/);checks++;equal(manager.diagnostics().lastError.capabilityUnavailable,undefined,'generic native errors cannot become unsupported by matching prose');
}
async function testSelectionConstructionAndPendingState(){
  for(const failure of ['manager','canvas']){
    const env=environment(),state={closed:0,initialized:0};
    const runtime=new Runtime.BackendRuntime({root:{},navigatorRef:env.navigatorRef,storage:{},locationRef:{},documentRef:null,
      managerFactory:()=>{if(failure==='manager')throw new Error('manager construction failed');return{close(){state.closed++},initialize(){state.initialized++},diagnostics(){return{status:'idle'}}}},
      canvasFactory:()=>{throw new Error('canvas construction failed')}});
    const result=await runtime.select('webgpu',{persist:false});equal(result.status,'fallback',failure+' creation failure follows safe fallback');equal(result.activeBackend,'webgl2');equal(result.presentationBackend,'webgl2');equal(result.requestedBackend,'webgpu');check(result.lastError.message.includes(failure+' construction failed'));equal(result.lastError.capabilityUnavailable,undefined);equal(state.initialized,0,'failed construction never starts a device');equal(state.closed,failure==='canvas'?1:0,'partial manager retired');check(result.firstFailure,'construction failure retained before cleanup');
  }
  let env=environment();const runtime=new Runtime.BackendRuntime({root:{},storage:{},locationRef:{},documentRef:null,canvasFactory:()=>env.canvas,
    managerFactory:options=>new Device.WebGPUDeviceManager({...options,navigatorRef:env.navigatorRef})});
  await runtime.select('webgpu',{persist:false});equal(runtime.activeBackend,'webgpu');const first=env;
  env=environment('adapter');const selecting=runtime.select('webgpu',{persist:false});await until(env.entered);
  equal(runtime.status,'initializing');equal(runtime.activeBackend,'webgl2','retired native platform cannot remain active during new acquisition');equal(runtime.presentationBackend,'webgl2');equal(first.calls.destroy,1,'old ready device retired before reselect');
  env.gate.resolve();await selecting;equal(runtime.activeBackend,'webgpu');equal(runtime.status,'ready-platform');runtime.close();
}
(async()=>{const capability=testStartupClassification();testStartupScreen(capability);await testCancelledAcquisitions();await testTypedUnavailabilityAndFallback();await testSelectionConstructionAndPendingState();console.log('NATIVE CAPABILITY/LIFECYCLE PASS: '+checks+' assertions; ordinary startup diagnostics, literal error rendering, late-bootstrap rejection, typed unavailability, construction failure fallback and asynchronous adapter/info/device/configure cancellation. CPU behavior only; no browser/GPU capability claim.');})().catch(error=>{console.error(error);process.exitCode=1});
