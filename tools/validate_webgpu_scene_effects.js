'use strict';
const assert=require('assert');
const E=require('../engine/webgpu_scene_effects.js'),W=require('../engine/webgpu_water.js'),F=require('../engine/webgpu_foliage.js'),S=require('../engine/webgpu_local_shadows.js'),P=require('../engine/pseudo_depth.js'),N=require('../engine/webgpu_gtao_native.js');
let checks=0;function check(value,message){assert(value,message);checks++;}function same(a,b,message){assert.deepStrictEqual(a,b,message);checks++;}
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};}
const lamp=(x=0,angle=0)=>({id:'cone',type:'cone',position:[x,0,22],radius:248,direction:[Math.cos(angle),Math.sin(angle)],innerCos:.95,outerCos:.85,color:[1,.9,.8],intensity:2});
function scene(scale=1){const l=lamp();l.position=l.position.map(v=>v*scale);l.radius*=scale;return{frame:{roomId:'r',logicalSize:[640*scale,360*scale]},settings:{lighting:true,worldScale:scale},lights:[l]};}
async function main(){
  const nativeDefaults={gtao:'Off',ssgi:'Off',atmosphere:'Off',waterLighting:false,foliageLighting:false,shadowEdges:'Soft',presentationGrade:'Night'};
  same(E.DEFAULTS,nativeDefaults,'native candidate defaults to readable Night; every new effect remains Off and shadows Soft');
  same(E.normalizeOptions(),nativeDefaults,'normalization without selection uses native candidate defaults');
  same(E.createRuntime().settings(),nativeDefaults,'fresh ordinary runtime exposes the same native defaults');
  same(E.normalizeOptions({presentationGrade:'original'}),{...nativeDefaults,presentationGrade:'Original'},'explicit Original remains case-insensitive and exact');
  same(E.normalizeOptions({presentationGrade:'unrecognized'}),nativeDefaults,'invalid grade falls back to the declared native default');
  const storedOriginal={...nativeDefaults,presentationGrade:'Original'},originalStore={getItem:()=>JSON.stringify(storedOriginal)};
  same(E.createRuntime({storage:originalStore}).settings(),storedOriginal,'previous explicit Original selection survives the new candidate default');
  const override=E.createRuntime({storage:{getItem:()=>JSON.stringify(nativeDefaults)},location:{search:'?webgpuPresentationGrade=Original'}});
  same(override.settings(),storedOriginal,'explicit Original URL overrides stored Night');
  const copiedSelection=override.settings();copiedSelection.presentationGrade='Night';
  same(override.settings(),storedOriginal,'a returned settings copy cannot silently change the grade');
  const legacyGraphics=Object.freeze({shadowLift:-.1,contrast:1.2,ambient:.3}),legacyState=JSON.stringify(legacyGraphics);
  const preservedFallback=E.createRuntime({root:{game:{graphics:legacyGraphics}},location:{search:'?webgpuPresentationGrade=Night'}});
  preservedFallback.setOptions({presentationGrade:'Original'},{persist:false});
  same(JSON.stringify(legacyGraphics),legacyState,'native grade selection does not write shared WebGL2 graphics settings');
  same(preservedFallback.settings(),storedOriginal,'API can restore Original without changing independent effects or shadows');
  const stored=new Map([[E.STORAGE_KEY,'{broken']]),storage={getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)};
  const runtime=E.createRuntime({storage,location:{search:'?webgpuGTAO=High&webgpuSSGI=Medium&webgpuWaterLighting=1&webgpuPresentationGrade=Night'}});
  same(runtime.settings(),{gtao:'High',ssgi:'Medium',atmosphere:'Off',waterLighting:true,foliageLighting:false,shadowEdges:'Soft',presentationGrade:'Night'},'valid query survives malformed old storage');
  runtime.setOptions({gtao:'Off',foliageLighting:true},{persist:false});check(runtime.settings().ssgi==='Medium'&&runtime.settings().waterLighting,'effect controls are independent');
  same(runtime.diagnostics().autoWebGPUEnabled,false,'effects runtime never promotes Auto');
  same(E.lightState([lamp()],1),E.lightState(scene(3).lights,3),'native and authored light state agree');
  check(!E.lightDiscontinuity(E.lightState([lamp()]),E.lightState([lamp(1,.02)])).reject,'small continuous light motion retains bounded donors');
  check(E.lightDiscontinuity(E.lightState([lamp()]),E.lightState([lamp(20)])).reason==='light-position-jump','teleport rejects previous lighting');
  check(E.lightDiscontinuity(E.lightState([lamp()]),E.lightState([lamp(0,.2)])).reason==='cone-direction-change','abrupt cone turn rejects previous lighting');
  check(E.lightDiscontinuity(E.lightState([lamp()]),[]).reject,'light deletion rejects history');
  const changed=lamp();changed.color=[.1,.4,1];check(E.lightDiscontinuity(E.lightState([lamp()]),E.lightState([changed])).reject,'colour discontinuity rejects history');
  const made=[],events=[];let gate=null;
  class Producer{
    constructor(options){this.options=options;this.valid=false;this.closed=false;this.kind=this.constructor.kind;made.push(this);}
    sourceFromPaths(...paths){return{paths};}
    async update(source,options){events.push({kind:this.kind,source,options});if(gate&&this.kind==='ao')await gate.promise;this.valid=true;}
    bindings(){return{composed:this.composed||(this.composed={kind:'indirect-composed'}),visibility:{}};}
    invalidate(reason){this.valid=false;this.reason=reason;}
    close(){this.closed=true;this.valid=false;}
    diagnostics(){return{kind:this.kind,valid:this.valid,closed:this.closed};}
  }
  class AO extends Producer{}AO.kind='ao';class Temporal extends Producer{}Temporal.kind='temporal';class GI extends Producer{}GI.kind='gi';
  const api={GTAO:{WebGPUGTAONative:AO},Temporal:{WebGPUGTAOTemporal:Temporal},SSGI:{WebGPUSSGI:GI},
    GTAOQuality:{resolveQuality:name=>({name,gtao:{enabled:true,directions:6,steps:4}})},
    Lighting:{buildCanonicalLights:s=>s.lights||[]},Forward:{sourceFromPaths:paths=>paths}};
  const device={queue:{}},coordinator=new E.WebGPUSceneEffects({device,width:1920,height:1080,api}),direct={createView:()=>({kind:'direct-view'})},lighting={outputTexture:()=>direct},gb={},depth={},visibility={};
  coordinator.beginFrame(scene(3),{});await coordinator.updateAmbient(gb,depth);const base=await coordinator.resolveColour(lighting,gb,depth,visibility);
  check(made.length===0&&base.kind==='direct-view','Off allocates no effect producers and preserves direct-only source');
  coordinator.beginFrame(scene(3),{gtao:'Medium'});await coordinator.updateAmbient(gb,depth);
  check(made.length===2&&coordinator.ambientProducer()===coordinator.temporal,'GTAO output is adopted temporal producer');
  check(coordinator.temporal.options.statsMode==='deferred'&&coordinator.temporal.options.statsSlots===3&&coordinator.temporal.options.counterMode==='aggregated','normal frames use bounded deferred adopted statistics');
  check(events[0].options.worldScale===3&&events.every(e=>e.options.wait===false),'native coordinates and no blocking effect waits');
  coordinator.beginFrame(scene(3),{gtao:'Medium',ssgi:'High'});await coordinator.updateAmbient(gb,depth);const indirect=await coordinator.resolveColour(lighting,gb,depth,visibility),gi=events.find(e=>e.kind==='gi');
  check(indirect.kind==='indirect-composed'&&gi.source.paths[2]===base,'SSGI snapshots direct input, not its own composed output');
  check(gi.source.paths[3]===visibility&&gi.options.enabled===true&&gi.options.quality==='High'&&gi.options.worldScale===3,'indirect uses canonical ambient visibility and independent quality');
  const forward=coordinator.forwardSource(lighting,gb,depth,visibility,{world:true});
  check(forward.ssgi===coordinator.ssgi&&forward.worldScale===3&&forward.hierarchy===depth,'forward surfaces borrow current canonical effects');
  coordinator.beginFrame(scene(3),{gtao:'High',ssgi:'High'});check(coordinator.temporal.reason==='gtao-quality-change'&&coordinator.ssgi.reason==='direct-input-option-change','GTAO quality change rejects both affected histories');
  coordinator.beginFrame(scene(3),{gtao:'High',ssgi:'High',shadowEdges:'Detail'});check(coordinator.ssgi.reason==='direct-input-option-change','shadow reconstruction mode rejects direct colour history');
  const priorRevision=coordinator.meta.lightRevision,changedMaterial=scene(3);changedMaterial.settings.ambient=.3;coordinator.beginFrame(changedMaterial,{gtao:'High',ssgi:'High',shadowEdges:'Detail'});check(coordinator.meta.lightRevision!==priorRevision,'ambient/material change rejects donor radiance');
  const priorSpecularRevision=coordinator.meta.lightRevision;changedMaterial.settings.pbrSpecularStrength=1.5;coordinator.beginFrame(changedMaterial,{gtao:'High',ssgi:'High',shadowEdges:'Detail'});check(coordinator.meta.lightRevision!==priorSpecularRevision,'actual pbrSpecularStrength setting rejects old direct-colour donors');
  coordinator.invalidate('room-change');check(!coordinator.temporal.valid&&!coordinator.ssgi.valid,'room changes invalidate both temporal histories');
  coordinator.beginFrame(scene(3),{});check(made.every(p=>p.closed)&&!coordinator.ambientProducer(),'Off releases all optional producers');
  same(await coordinator.resolveColour(lighting,gb,depth,visibility),base,'Off restores original cached direct view');
  coordinator.close();assert.throws(()=>coordinator.beginFrame(scene()),/closed/);checks++;
  const pending=new E.WebGPUSceneEffects({device,width:1920,height:1080,api});pending.beginFrame(scene(3),{gtao:'Medium'});gate=deferred();const promise=pending.updateAmbient(gb,depth);pending.close();gate.resolve();await assert.rejects(promise,/closed/);check(made.slice(-2).every(p=>p.closed),'close during an awaited producer stops publication and releases owned producers');gate=null;
  // Exercise the actual native GTAO adapter's late-pipeline cleanup after close.
  const native=Object.create(N.WebGPUGTAONative.prototype),compile=deferred();let clears=0;
  Object.assign(native,{closed:false,width:2,height:2,generation:1,invalidationCount:0,registry:{close(){}},pipelines:{clear(){clears++;}},_pipelines:async()=>{await compile.promise;native.rawPipeline={};native.upPipeline={};}});
  const late=native.update({width:2,height:2,depthRangeView:{},normalView:{}},{wait:false});native.close();compile.resolve();await assert.rejects(late,/lifecycle/);check(native.rawPipeline===null&&native.upPipeline===null&&clears>=2,'late native GTAO preparation cannot retain pipeline references after close');
  const point=[80,60],ripples=[{x:78,y:62,radius:36,age:.35,amplitude:1.2,foam:.8}],settings={waterQuality:3},reference=W.spectrumGradient(point,.7,settings,ripples);
  for(const scale of [.5,1,2,3,4,8]){
    const nativeWave=W.spectrumGradient(point.map(v=>v*scale),.7,{...settings,worldScale:scale},ripples);
    for(const key of Object.keys(reference))check(Math.abs(nativeWave[key]-reference[key])<1e-11,'authored water/ripple spectrum invariant at native scale '+scale+' '+key);
    const bytes=W.packParams(640*scale,360*scale,0,{worldScale:scale},1,1,'final');check(new Float32Array(bytes.buffer,bytes.byteOffset)[28]===scale,'water uses spare native-unit uniform lane');
    for(const category of ['BROAD_LEAF','BUSH','SHORT_GRASS'])for(const h of [2,7,12]){
      const authored={x:80,rootY:60,w:8,h,category,variation:.4,bendScale:1,rootCutoff:.35,bendExponent:1.6},scaled={...authored,x:80*scale,rootY:60*scale,w:8*scale,h:h*scale,worldScale:scale,authoredHeight:h};
      same(F.classificationFor(scaled),F.classificationFor(authored),'native size cannot promote tiny foliage into a macro caster');
      const a=F.referenceBend(authored,.7),b=F.referenceBend(scaled,.7,{worldScale:scale});check(Math.abs(b/scale-a)<1e-11,'foliage wind phase and bend stay in authored units');
    }
  }
  const width=9,height=5,size=width*height,input={width,height,visibility:new Float32Array(size).fill(1),objectIds:new Uint32Array(size).fill(1),coverage:new Float32Array(size).fill(1),heights:new Float32Array(size),depth:new Float32Array(size).fill(.5)};
  for(let y=0;y<height;y++)input.visibility[y*width+4]=.24;
  const driver={type:'point',position:[-180,2,22],radius:500},baseSettings={selfShadowQuality:2,selfShadowMaxDistance:176};
  const raw=S.selfReconstructionReference(input,driver,{...baseSettings,selfShadowReconstructionStrength:0}),detail=S.selfReconstructionReference(input,driver,{...baseSettings,selfShadowReconstructionStrength:.35}),soft=S.selfReconstructionReference(input,driver,baseSettings);
  for(let i=0;i<size;i++){check(raw[i]===input.visibility[i],'Raw shadow mode preserves unfiltered visibility');check(Math.abs(detail[i]-(raw[i]+.35*(soft[i]-raw[i])))<1e-10,'Detail is bounded symmetric reconstruction at35percent strength');}
  const stripe=2*width+4;check(detail[stripe]<soft[stripe]&&detail[stripe]>raw[stripe],'Detail retains stronger thin-shadow contrast than Soft');
  const detailBytes=S.selfFrameBytes(width,height,{...baseSettings,selfShadowReconstructionStrength:.35},1);check(Math.abs(new Float32Array(detailBytes.buffer,detailBytes.byteOffset)[5]-.35)<1e-7,'shadow strength uses accepted spare frame lane');
  console.log(JSON.stringify({ok:true,checks,evidenceBoundary:'CPU/reference and producer lifecycle tests; actual normal-game captures and GPU compilation are separate mandatory evidence.'}));
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
