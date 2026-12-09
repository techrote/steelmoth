'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const F=require('../engine/foliagefx.js'),GPU=require('../engine/webgpu_foliage.js');
const B=require('../engine/webgl2_scene_adapter.js'),P=require('../engine/webgpu_scene_presenter.js');
let checks=0;const same=(a,b,label)=>{assert.deepEqual(a,b,label);checks++;},ok=(value,label)=>{assert.ok(value,label);checks++;};
const manifest={source_size:[128,128],world_scale:.5,regions:{broad_leaf:[0,0,64,96]},roles:{foliage_pool:['broad_leaf']},region_meta:{}};
const gl={createBuffer:()=>({}),bindBuffer(){},bufferData(){},ARRAY_BUFFER:1,STATIC_DRAW:2,DYNAMIC_DRAW:3};
class CPUFoliage extends F.FoliageFX{_initGL(){}}
const authority=new CPUFoliage(gl,{manifest});
const descriptor={signature:'wet_relay|authored:test',seed:9,clumps:[{x:100,y:120,radius:8,density:.35}]};
const settings={foliageQuality:3,foliageFreezeWind:false,foliageFX:true,ambientInitial:.5};
authority.setDescriptor(descriptor,settings);
ok(authority.instanceBuffer.count>0,'actual generator provides bounded rooted instances');
const subject=authority.instanceBuffer.instances[0],calls=[],fallback=[];
const renderer={foliageFX:authority,webgpuPresentationSources:{foliageDescriptor:structuredClone(descriptor)},staticMaterialSprites:[],begin(){},end(...args){fallback.push(args)}};
for(const method of B.CAPTURE_METHODS)renderer[method]=()=>{};
const game={renderer,room:{key:'wet_relay',bridgeSegments:[],spec:{}},graphics:settings,art:{manifest,roles:{},regions:{}},
  x:subject.x,y:subject.rootY-22,vx:0,vy:0,followers:{units:[]},creatures:{units:[]},miniGuides:{units:[]},
  paused:false,isModal:()=>false,state:{roomComplete:()=>false},flock:{configure(){}},
  transitionCooldown:0,toastTimer:10,completionHudTimer:0,pulseLight:0,ambientLevel:.5,playerSplashClock:99,
  updateStep(name,fn){calls.push(name);if(name==='foliage-fx')fn();},
  backendRuntime:{presentationBackend:'webgpu',consumeScene:()=>true}};
// Execute the original complete Game.update body. Decorative systems are isolated
// through its existing updateStep hook; the canonical foliage call runs verbatim.
const source=fs.readFileSync(path.join(__dirname,'../engine/game.js'),'utf8');
const end=source.indexOf('  checkMothPickups(){'),start=source.lastIndexOf('  update(dt,now){',end);
assert(start>=0&&end>start);const body=source.slice(start,end).trim().replace(/^update\(dt,now\)/,'function(dt,now)');
const update=new Function('$','return ('+body+');')(()=>({classList:{contains:()=>true,remove(){}}}));
const actorStart=source.indexOf('  foliageInteractionSources(){'),actorEnd=source.indexOf('\n  updateMouseAimFromEvent(',actorStart);
game.foliageInteractionSources=new Function('TILE','dist','return ('+source.slice(actorStart,actorEnd).trim().replace(/^foliageInteractionSources\(\)/,'function()')+');')(16,Math.hypot);
const bridge=new B.RenderSceneBridge(game);
function capture(now=5000){renderer.begin();renderer.end([1,1,1],[],[],settings,[],{time:now/1000},null,null,null,{time:now/1000},null);return game.renderScene;}
const initial=capture(0);same(initial.frame.foliage.timeSeconds,0,'zero is a real authority wind clock');
same(initial.frame.foliage.instances[0].flags,0,'initial classifier starts behind');
for(let i=1;i<=4;i++)update.call(game,.05,i*50);
const frame=capture(5000),front=frame.frame.foliage;
ok(calls.filter(x=>x==='foliage-fx').length===4,'original update advances foliage under native exclusive presentation');
same(fallback.length,0,'native scene ownership suppresses only WebGL2 end, not gameplay update');
ok(front.instances[0].flags>.5,'real actor overlap completes debounce and foreground blend');
const previousNativeAuthority=new GPU.FoliageFrameAuthority(manifest);previousNativeAuthority.setDescriptor(descriptor,settings);
for(let i=1;i<=4;i++)previousNativeAuthority.update(0,game.foliageInteractionSources(),settings,i*.05);
same(previousNativeAuthority.instances[0].flags,0,'the former native zero-dt call cannot complete this same real overlap');
same(front.sources.length,1,'captured original actor field is bounded and present');
ok(front.sources[0]!==authority.interactionField.bounded()[0]&&front.sources[0].recoveryA!==authority.interactionField.bounded()[0].recoveryA,'source/recovery state does not alias gameplay');
same(front.timeSeconds,.2,'snapshot preserves original gameplay wind time, distinct from render time');
settings.foliageFX=false;for(let i=1;i<=12;i++)update.call(game,.05,200+i*50);
ok(authority.instanceBuffer.instances[0].flags<.5,'disabled interaction fades canonical foreground state back');
same(authority.instanceBuffer.count,front.instances.length,'disabled interaction preserves authored foliage geometry');
settings.foliageFX=true;
ok(front.instances!==authority.instanceBuffer.instances&&front.instances[0]!==subject&&front.instances[0].uv!==subject.uv,'instances and nested UV arrays do not alias the live authority');
const packed=GPU.packInstances(P.scaleFoliageInstances(front.instances,{x:1.5,y:1.5,uniform:1.5}));
const privateAuthority={setDescriptor(){throw new Error('ordinary snapshot must not reset a private classifier')},update(){throw new Error('ordinary snapshot must not advance twice')}};
const presenter=Object.assign(Object.create(P.WebGPUScenePresenter.prototype),{api:{Foliage:GPU},game,foliageAuthority:privateAuthority});
const consumed=presenter._foliageFrame(frame);
same(GPU.packInstances(P.scaleFoliageInstances(consumed.instances,{x:1.5,y:1.5,uniform:1.5})),packed,'native pack includes the canonical foreground blend');
subject.flags=0;subject.uv[0]=.99;authority.time=123;renderer.webgpuPresentationSources.foliageDescriptor=null;
same(presenter._foliageFrame(frame),consumed,'frozen replay survives live flags, UV, time and descriptor removal');
ok(consumed.instances!==front.instances&&consumed.instances[0].uv!==front.instances[0].uv,'native takes its own bounded copy before GPU awaits');
renderer.webgpuPresentationSources.foliageDescriptor=structuredClone(descriptor);
authority.time=0;settings.foliageFreezeWind=true;update.call(game,.05,9000);
const frozen=capture(12000);same(frozen.frame.foliage.timeSeconds,0,'freeze wind keeps zero while scene logical time advances');
same(presenter._foliageFrame(frozen).timeSeconds,0,'zero captured wind time never falls back to render clock');
settings.foliageFreezeWind=false;
const nextDescriptor={...descriptor,signature:'pump_choir|authored:test'};game.room.key='pump_choir';
authority.setDescriptor(nextDescriptor,settings);renderer.webgpuPresentationSources.foliageDescriptor=structuredClone(nextDescriptor);
const roomFrame=capture(13000);ok(roomFrame.frame.foliage.instances.every(p=>p.flags===0),'new room rebuild starts canonical foreground flags at zero');
same(front.instances[0].flags,consumed.instances[0].flags,'room reset cannot mutate a captured earlier scene');
const freshPresenter=Object.assign(Object.create(P.WebGPUScenePresenter.prototype),{api:{Foliage:GPU},game});
same(freshPresenter._foliageFrame(roomFrame),roomFrame.frame.foliage,'backend reselection consumes current gameplay authority without carried private state');
for(const change of [v=>v.roomId='wrong',v=>v.descriptorKey+='wrong',v=>v.descriptorSignature='wet_relay|wrong',v=>v.timeSeconds=NaN,v=>v.instances.push(...Array(209).fill(v.instances[0])),v=>v.sources.push(...Array(9).fill(v.sources[0])),v=>v.sources[0].recoveryA.age=NaN]){
  const bad=structuredClone(roomFrame);change(bad.frame.foliage);assert.throws(()=>freshPresenter._foliageFrame(bad),/invalid captured/);checks++;
}
renderer.webgpuPresentationSources.foliageDescriptor={...nextDescriptor,signature:'wrong_room|stale'};
assert.throws(()=>B.captureFoliageFrame(renderer,'pump_choir'),/identity/);checks++;
renderer.webgpuPresentationSources.foliageDescriptor=structuredClone(nextDescriptor);
authority.ready=false;same(B.captureFoliageFrame(renderer,'pump_choir'),null,'unavailable authority explicitly yields no foliage');authority.ready=true;
authority.setDescriptor({...nextDescriptor,signature:'pump_choir|empty',clumps:[]},settings);renderer.webgpuPresentationSources.foliageDescriptor=structuredClone(authority.descriptor);
same(B.captureFoliageFrame(renderer,'pump_choir').instances,[],'an empty authored descriptor remains explicitly empty');
same(freshPresenter._foliageFrame({frame:{roomId:'pump_choir',foliage:null}}),null,'captured absence does not fall through to a live descriptor');
// Synthetic fixtures have an explicit scene-only authority; repeated logical
// frames cannot advance debounce, while rewinds/room changes reset it.
const synth=Object.assign(Object.create(P.WebGPUScenePresenter.prototype),{api:{Foliage:GPU},game:{art:{manifest}}});
const synthetic={frame:{roomId:'fixture',timeMs:0,syntheticFoliage:{descriptor,actors:[]}},settings:{foliageQuality:3}};
let sf=synth._foliageFrame(synthetic),target=sf.instances[0];
synthetic.frame.syntheticFoliage.actors=[{id:'actor',x:target.x,y:target.rootY-8,halfW:6,halfH:12,radius:24}];
for(let i=1;i<=5;i++){synthetic.frame.timeMs=i*50;sf=synth._foliageFrame(synthetic);}
ok(sf.instances[0].flags>.5,'synthetic logical elapsed time can complete real depth debounce');
same(synth._foliageFrame(synthetic),sf,'repeated frozen synthetic frame advances neither blend nor wind');
synthetic.frame.timeMs=0;sf=synth._foliageFrame(synthetic);same(sf.instances[0].flags,0,'rewound synthetic logical clock resets classification');
synthetic.frame.roomId='next-fixture';synthetic.frame.timeMs=5000;sf=synth._foliageFrame(synthetic);same(sf.instances[0].flags,0,'synthetic room change resets classification');
synthetic.settings.foliageFreezeWind=true;synthetic.frame.timeMs=9000;same(synth._foliageFrame(synthetic).timeSeconds,5,'synthetic freeze uses the previous authority clock');
// Reuse the inherited lifecycle harness to execute the actual async _render.
const harness=fs.readFileSync(path.join(__dirname,'validate_sm505_presenter_lifecycle.js'),'utf8').split('(async()=>{')[0];
const {environment,prepareRender,until}=new Function('require',harness+'\nreturn {environment,prepareRender,until};')(require);
(async()=>{
  const e=environment('render:gb'),s=prepareRender(e);s.frame={...s.frame,roomId:frozen.frame.roomId,timeMs:12000,foliage:structuredClone(frozen.frame.foliage)};
  e.p.game.renderer.webgpuPresentationSources={foliageDescriptor:null};let uploaded,encoded,plan;
  e.p.foliage={upload(instances,motion){uploaded=instances;this.motion=motion;this.count=instances.length;},sourceFromPaths:()=>({}),encode(enc,src,cfg,time){encoded={cfg,time};},close(){}};
  e.p.foliageRaster={};e.p._renderFoliageStage=()=>{};e.p.api.Foliage.renderSettings=GPU.renderSettings;
  e.p.api.Ordering.buildFramePlan=value=>(plan=value);e.p.foliageAuthority=privateAuthority;
  const pending=e.p._render(s);await until(()=>e.state.entered);
  s.frame.foliage.timeSeconds=999;s.frame.foliage.instances[0].flags=.999;s.frame.foliage.instances[0].uv[0]=.875;s.frame.foliage.sources[0].recoveryA.age=999;
  e.gate.resolve();await pending;
  same(e.p.foliage.motion.sources,frozen.frame.foliage.sources,'actual render preserves nested recovery state across its GPU await');
  same(encoded.time,0,'actual async native render encodes authoritative frozen zero wind');
  same(encoded.cfg.foliageQuality,frozen.frame.foliage.quality,'actual upload quality matches the captured authority');
  same(uploaded.map(p=>p.flags),frozen.frame.foliage.instances.map(p=>p.flags),'actual GPU upload path retains canonical front blends');
  same(uploaded[0].uv,frozen.frame.foliage.instances[0].uv,'async render captured nested UV before its first GPU await');
  same(plan.foliage.instances,e.p.lastFoliageFrame.instances,'ordering and completed-frame diagnostics refer to the actual consumed snapshot');
  same(e.p.completedFrames,1,'captured snapshot is published only after a completed native frame');
  e.p.close();same(e.p.lastFoliageFrame,null,'retirement releases the completed snapshot');
  console.log(JSON.stringify({ok:true,checks,boundary:'Original Game.update/actor-source code and real foliage generation/classifier/buffers; native async render with mocked GPU resources. Physical visual qualification remains separate.'}));
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
