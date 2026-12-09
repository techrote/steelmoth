'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const B=require('../engine/webgl2_scene_adapter.js'),P=require('../engine/webgpu_scene_presenter.js');
const W=require('../engine/webgpu_water.js'),Surface=require('../engine/surfacefx.js');
let checks=0;
const same=(a,b,label)=>{assert.deepEqual(a,b,label);checks++;};
const ok=(condition,label)=>{assert.ok(condition,label);checks++;};
const rejects=(fn,pattern)=>{assert.throws(fn,pattern);checks++;};
const sources=new Surface.BoundedSources(12);
sources.add({x:280,y:200,age:0,life:1.2,radius:54,amplitude:.7,foam:.8});
const renderer={surfaceFX:{water:{ready:true,sources}},webgpuPresentationSources:{waterSignature:'wet_relay|bridge:0'},staticMaterialSprites:[],begin(){},end(){}};
for(const method of B.CAPTURE_METHODS)renderer[method]=()=>{};
const game={renderer,room:{key:'wet_relay'},backendRuntime:{consumeScene:()=>true}};
new B.RenderSceneBridge(game);
function capture(now){renderer.begin();renderer.end([1,1,1],[],[],{},[],{time:now/1000},{time:now/1000});return game.renderScene;}
const scene=capture(0),water=scene.frame.water;
same(water.timeSeconds,0,'zero is a valid original render clock');
same(water.ripples[0].age,0,'scene capture neither ages nor retires ripples');
same(water.sourceSignature,'wet_relay|bridge:0','authored source identity is captured');
ok(water.ripples!==sources.items&&water.ripples[0]!==sources.items[0],'mutable gameplay events are detached');
const retained=P.capturedWaterFrame(scene);
ok(retained!==water&&retained.ripples!==water.ripples,'presenter copies its input before awaiting');
const originalBytes=W.packRipples(retained.ripples).bytes;
sources.update(.4);sources.add({x:320,y:192,age:0,life:.9,radius:42,amplitude:1,foam:.4});
same(W.packRipples(P.capturedWaterFrame(scene).ripples).bytes,originalBytes,'live updates after frame capture cannot alter uploaded ripple bytes');
same(capture(500).frame.water.ripples.map(v=>v.age),[.4,0],'next scene observes the actual single gameplay update');
sources.update(2);
same(capture(2500).frame.water.ripples,[],'original authority retires expired events');
same(W.packRipples(P.capturedWaterFrame(scene).ripples).bytes,originalBytes,'retirement does not erase an in-flight frame');
for(let i=0;i<20;i++)sources.add({x:i,y:200,age:0,life:1,radius:20,amplitude:.5,foam:.2});
same(capture(3000).frame.water.ripples.length,12,'original bounded authority and native cap agree');
same(W.normalizeRipples(sources.items,0),[],'zero ripple budget cannot become slice(-0) and admit all events');
same(W.packRipples(sources.items,0).ripples,[],'zero ripple budget reaches the GPU packing boundary');
same(W.normalizeRipples(sources.items,2).map(v=>v.x),[18,19],'bounded selection keeps newest events in original order');
for(const mutate of [v=>v.roomId='other',v=>v.sourceSignature='other|0',v=>v.timeSeconds=NaN,v=>v.ripples[0].x=NaN,v=>v.ripples=Array(13).fill(v.ripples[0])]){
  const invalid=structuredClone(scene);mutate(invalid.frame.water);rejects(()=>P.capturedWaterFrame(invalid),/invalid captured/);
}
same(P.capturedWaterFrame({frame:{timeMs:1000,water:null}}),{timeSeconds:1,ripples:[]},'explicit absence is neutral and never reads live events');
same(P.capturedWaterFrame({frame:{timeMs:1000}}),{timeSeconds:1,ripples:[]},'synthetic scene without water is neutral');
renderer.webgpuPresentationSources.waterSignature='pump_choir|bridge:0';
rejects(()=>B.captureWaterFrame(renderer,'wet_relay',0),/inconsistent/);
renderer.surfaceFX.water.ready=false;same(B.captureWaterFrame(renderer,'wet_relay',0),null,'unavailable original cosmetic producer has explicit absence');

// Actual revised canvas pixels are copied synchronously, once per revision.
// Releasing/replacing a retained canvas during an await cannot change the frame.
let reads=0,late=false;
const pixel=new Uint8ClampedArray([17,23,31,255,255,255,255,255]);
const canvas={width:2,height:1,getContext(){return{getImageData(){if(late)throw new Error('late canvas read');reads++;return{data:pixel};}}}};
const store={background:canvas,backgroundRevision:4,waterMask:canvas,waterRevision:6,waterSignature:'wet_relay|bridge:0'};
const uploads=[],masks=[];
const subject=Object.assign(Object.create(P.WebGPUScenePresenter.prototype),{game:{renderer:{webgpuPresentationSources:store}},lastRoomId:'wet_relay',lastSourceRevision:{background:3,water:5},device:{createTexture:()=>({})},queue:{writeTexture(...args){uploads.push(args)}},water:{setMask(...args){masks.push(args)}}});
const inputs=subject._capturePresentationInputs({frame:{roomId:'wet_relay'}});
same(reads,2,'only revised background/mask require pixel reads');
pixel.fill(0);late=true;store.backgroundRevision=7;store.waterRevision=8;store.waterSignature='pump_choir|bridge:0';canvas.width=1;canvas.height=1;
subject._uploadBackdrop(false,inputs);subject._updateWaterField('wet_relay',inputs);
same(Array.from(uploads[0][1]),[17,23,31,255,255,255,255,255],'backdrop upload retains its original exact RGBA bytes after canvas release');
same(Array.from(masks[0][0]),[0,1],'water upload retains its original authored red/alpha coverage');
same(masks[0].slice(1),[2,1,{roomId:'wet_relay',revision:'6'}],'native field retains the source room, dimensions and revision');
same(subject.lastSourceRevision,{background:4,water:6},'recorded GPU revisions describe uploaded bytes, not later source');
rejects(()=>subject._updateWaterField('pump_choir',inputs),/room changed/);
rejects(()=>subject._capturePresentationInputs({frame:{roomId:'wet_relay'}}),/different room/);
store.waterSignature='wet_relay|bridge:0';store.backgroundRevision=4;store.waterRevision=6;
same(subject._capturePresentationInputs({frame:{roomId:'wet_relay'}}),inputs,'unchanged frame reuses complete captured revision without pixel copy');
same(reads,2,'ordinary unchanged frames do not scan canvas pixels');
const source=fs.readFileSync(path.join(__dirname,'../engine/webgpu_scene_presenter.js'),'utf8');
ok(!source.includes('ripples:this.game.renderer.surfaceFX'),'native renderer never borrows live ripple events after awaits');
ok(source.indexOf('presentationInputs=retainedInputs||this._capturePresentationInputs(scene)')<source.indexOf('if(resize){await this._rebuild'),'accepted backdrop and coverage snapshot is selected before the first rendering await');
console.log(JSON.stringify({schema:'steelmoth-native-water-snapshot/v1',ok:true,checks,boundary:'Original bounded source events, real scene bridge and production packing; native upload methods mocked to expose await/room mutation. Actual browser presentation remains a separate gate.'}));
