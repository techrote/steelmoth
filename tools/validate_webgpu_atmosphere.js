'use strict';
const assert=require('assert'),A=require('../engine/webgpu_atmosphere.js');
let checks=0;const check=(value,label)=>{assert(value,label);checks++;};
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};}
function source(scale=1){
  return{width:128*scale,height:64*scale,shadowLightId:'cone',light:{id:'cone',type:'cone',position:[8*scale,32*scale,22*scale],radius:112*scale,direction:[1,0],innerCos:.97,outerCos:.88,color:[1,.65,.3],intensity:2},depthRangeView:{},objectView:{},macroMaskView:{},_stamps:[]};
}
function mockDevice(){
  const state={buffers:[],textures:[],pipelines:[],submits:0,maps:0,gate:null,passes:[]};
  const device={queue:{writeBuffer(buffer,offset,bytes){buffer.data=new Uint8Array(bytes.buffer,bytes.byteOffset||0,bytes.byteLength).slice();},submit(){state.submits++;},onSubmittedWorkDone:async()=>{}},
    createBuffer(d){const b={...d,destroyed:false,destroy(){this.destroyed=true;}};state.buffers.push(b);return b;},
    createTexture(d){const t={...d,destroyed:false,createView(){return{texture:this};},destroy(){this.destroyed=true;}};state.textures.push(t);return t;},
    createShaderModule(d){return{...d,async getCompilationInfo(){if(state.gate)await state.gate.promise;return{messages:[]};}};},
    createComputePipeline(d){const p={...d,getBindGroupLayout:()=>({})};state.pipelines.push(p);return p;},
    createRenderPipeline(d){const p={...d,getBindGroupLayout:()=>({})};state.pipelines.push(p);return p;},
    createBindGroup:d=>d,
    createCommandEncoder(){return{beginComputePass(d){state.passes.push(d);return{setPipeline(){},setBindGroup(){},dispatchWorkgroups(){},end(){}};},beginRenderPass(d){state.passes.push(d);return{setPipeline(){},setBindGroup(){},draw(){},end(){}};},finish(){return{};}}}
  };
  return{device,state};
}
async function main(){
  check(!A.normalizeOptions().enabled,'atmosphere defaults Off');
  for(const [quality,steps]of Object.entries({Medium:12,High:16,Ultra:20}))check(A.normalizeOptions({quality,enabled:true}).steps===steps,'quality has bounded independent trace budget');
  const s=source(),options={enabled:true},positive=A.referenceSample(s,[80,32],options);
  check(positive[0]>0&&positive[0]>positive[1]&&positive[1]>positive[2],'canonical warm cone produces faint positive scattering');
  check(positive.every(v=>v<=.12),'scattering stays energy bounded');
  check(A.referenceSample(s,[80,32],{enabled:false}).every(v=>v===0),'disabled state is neutral');
  check(A.referenceSample({...s,shadowLightId:'other'},[80,32],options).every(v=>v===0),'another light shadow cannot authorize scattering');
  check(A.referenceSample(s,[10,0],options).every(v=>v===0),'outside cone is neutral');
  check(A.referenceSample(s,[NaN,32],options).every(v=>v===0),'non-finite sample is neutral');
  check(!A.sourceStatus({...s,light:{...s.light,color:[Infinity,0,0]}},options).active,'malformed canonical input is inactive');
  check(!A.sourceStatus({...s,light:{...s.light,position:[-1,32,22]}},options).active,'offsurface emitter is inactive');
  const shadow=(x,y)=>({objectId:0,depth:[1,0],macro:x>=32&&x<=48?1:0});
  check(A.referenceSample(s,[80,32],options,shadow).every(v=>v===0),'an intervening canonical macro shadow blocks the whole ray even beyond its endpoint');
  const wall=(x,y)=>({objectId:x>=32&&x<=48?7:0,depth:[.1,.1],macro:0});
  check(A.referenceSample(s,[80,32],options,wall).every(v=>v===0),'shared foreground ownership blocks the beam');
  const emitter=()=>({objectId:9,depth:[.1,.1],macro:0});
  check(A.referenceSample(s,[80,32],options,emitter)[0]>0,'emitter owner does not self-occlude the source ray');
  const floor=()=>({objectId:7,depth:[.99,.99],macro:0});
  check(A.referenceSample(s,[80,32],options,floor)[0]>0,'a deeper receiver does not block the elevated beam');
  for(const scale of [.5,1,2,3,4,8]){
    const v=A.referenceSample(source(scale),[80*scale,32*scale],{...options,worldScale:scale});
    check(v.every((x,i)=>Math.abs(x-positive[i])<1e-12),'authored density and light shape are native-scale invariant');
    const bytes=A.parameterBytes(source(scale),{...options,worldScale:scale}),u=new Uint32Array(bytes.buffer),f=new Float32Array(bytes.buffer);
    check(bytes.byteLength===96&&u[20]===1&&u[21]===12&&f[18]===scale,'uniform carries exact bounded native contract');
  }
  const raySource={...s,light:{...s.light,position:[8.5,8.5,22]}};
  const single=(bx,by)=>(x,y)=>({objectId:Math.floor(x)===bx&&Math.floor(y)===by?7:0,depth:[.1,.1],macro:0});
  check(!A.rayVisibilityReference(raySource,[82.5,34.5],options,single(26,15)),'closed corner tangent blocks');
  check(A.rayVisibilityReference(raySource,[82.5,34.5],options,single(26,16)),'untouched corner neighbour is not overblocked');
  const horizontal={...s,light:{...s.light,position:[8.5,18,22]}};
  check(!A.rayVisibilityReference(horizontal,[80.5,18],options,single(21,17)),'grid-edge ray checks upper adjoining row');
  check(A.rayVisibilityReference({...horizontal,light:{...horizontal.light,position:[8.5,18.5,22]}},[80.5,18.5],options,single(21,17)),'non-edge horizontal ray keeps neighbouring row clear');
  check(!A.rayVisibilityReference(s,[80,32],options,single(31,31)),'integer edge thin pixel cannot fall between density taps');
  check(A.normalizeOptions({visibilityBudget:99999}).visibilityBudget===256,'fixed maximum adaptive visit budget');
  check(A.normalizeOptions({visibilityBudget:0}).visibilityBudget===1,'budget cannot disable visibility');
  const hierarchyBytes=A.parameterBytes({...s,depthLevelViews:Array(12).fill({})},{enabled:true});
  check(new Uint32Array(hierarchyBytes.buffer)[22]===8&&new Uint32Array(hierarchyBytes.buffer)[23]===256,'uniform caps shared hierarchy level and visits');
  // Independent integer-orientation closed-box intersection sweep. These fixtures
  // do not reuse the production/reference slab interval routine.
  const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const within=(p,a,b)=>p[0]>=Math.min(a[0],b[0])&&p[0]<=Math.max(a[0],b[0])&&p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1]);
  const crosses=(a,b,c,d)=>{const p=orient(a,b,c),q=orient(a,b,d),r=orient(c,d,a),t=orient(c,d,b);return(p===0&&within(c,a,b))||(q===0&&within(d,a,b))||(r===0&&within(a,c,d))||(t===0&&within(b,c,d))||(p*q<0&&r*t<0);};
  let seed=702;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  for(let i=0;i<120;i++){
    const a=[Math.floor(rand()*48),Math.floor(rand()*48)],b=[Math.floor(rand()*48),Math.floor(rand()*48)],x=Math.floor(rand()*24)*2,y=Math.floor(rand()*24)*2;
    const inside=p=>p[0]>=x&&p[0]<=x+2&&p[1]>=y&&p[1]<=y+2;
    const expected=inside(a)||inside(b)||crosses(a,b,[x,y],[x+2,y])||crosses(a,b,[x+2,y],[x+2,y+2])||crosses(a,b,[x+2,y+2],[x,y+2])||crosses(a,b,[x,y+2],[x,y]);
    check(!!A.segmentCellInterval(a.map(v=>v/2),b.map(v=>v/2),x/2,y/2)===expected,'independent closed-cell ray sweep '+i);
  }
  const {device,state}=mockDevice(),producer=new A.WebGPUAtmosphere({device,width:128,height:64});
  await producer.update(s,{enabled:true});producer.encode(device.createCommandEncoder(),{});
  const allocated=[state.buffers.length,state.textures.length,state.pipelines.length];
  for(let i=0;i<16;i++){await producer.update(s,{enabled:true,quality:i%2?'High':'Medium'});producer.encode(device.createCommandEncoder(),{});}
  assert.deepStrictEqual([state.buffers.length,state.textures.length,state.pipelines.length],allocated);checks++;
  check(allocated[0]===1&&allocated[1]===1&&allocated[2]===2,'only one quarter field and one uniform are persistent');
  check(state.pipelines.find(p=>p.fragment).fragment.targets[0].blend.color.dstFactor==='one','native composite adds scattering before post');
  await producer.update(s,{enabled:false});check(new Uint32Array(state.buffers[0].data.buffer)[20]===0,'disable writes a neutral frame, never reuses an old beam');
  await producer.update({...s,shadowLightId:'other'},{enabled:true});check(!producer.snapshot.active&&producer.snapshot.reason==='cone-shadow-driver-mismatch','driver mismatch is observable and neutral');
  producer.invalidate('room-change');assert.throws(()=>producer.encode(device.createCommandEncoder(),{}),/invalid/);checks++;
  producer.close();check(state.buffers.every(b=>b.destroyed)&&state.textures.every(t=>t.destroyed),'close destroys all owned resources');
  const late=mockDevice(),pending=new A.WebGPUAtmosphere({device:late.device,width:128,height:64});late.state.gate=deferred();
  const promise=pending.update(s,{enabled:true});await Promise.resolve();pending.close();late.state.gate.resolve();await assert.rejects(promise,/closed|lifecycle/);checks++;
  check(late.state.submits===0&&late.state.buffers.every(b=>b.destroyed)&&late.state.textures.every(t=>t.destroyed),'close during preparation cannot submit or retain resources');
  // Exercise actual sourceFromPaths captures rather than hand-building their
  // private stamp layout. Depth hierarchy can rebuild without changing extent
  // or public generation; a replacement registry may also restart at one.
  const changes=[
    ['same-extent hierarchy rebuild',x=>{x.hierarchy.buildCount++;}],
    ['hierarchy invalidation and rebuild',x=>{x.hierarchy.valid=false;x.hierarchy.invalidationCount++;x.hierarchy.buildCount++;x.hierarchy.valid=true;}],
    ['hierarchy resource replacement',x=>{x.hierarchy.resourceGeneration++;}],
    ['replacement registry at same generation',x=>{x.hierarchy.registry={generation:1};}],
    ['registry generation advance',x=>{x.hierarchy.registry.generation++;}],
    ['private producer generation',x=>{x.gbuffer._generation++;}],
    ['ownership pass advance',x=>{x.gbuffer.ownershipRenderCount++;}],
    ['macro field update',x=>{x.dso.updateCount++;}],
    ['G-buffer atlas replacement',x=>{x.gbuffer.atlas={};}],
    ['direct G-buffer close',x=>{x.gbuffer.atlas=null;x.gbuffer.registry.resources.clear();}],
    ['same-size resource replacement',x=>{x.hierarchy.registry.createCount++;x.hierarchy.registry.destroyCount++;}]
  ];
  for(const [label,change]of changes)for(const phase of ['update','encode']){
    const stale=mockDevice(),p=new A.WebGPUAtmosphere({device:stale.device,width:128,height:64});
    const common=()=>({width:128,height:64,device:stale.device,valid:true,registry:{generation:1,resources:new Map([['canonical',{}]]),createCount:1,destroyCount:0}});
    const gbuffer={...common(),atlas:{},_generation:1,renderCount:1,ownershipRenderCount:1,_views:()=>({objectId:{}})};
    const hierarchy={...common(),resourceGeneration:1,buildCount:1,invalidationCount:0,levelView:()=>({})};
    const dso={...common(),generation:1,updateCount:1,bindings:()=>({mask:{},lightId:'cone'})};
    const scene={playerCone:{id:'cone',type:'cone',x:8,y:32,z:22,range:112,dx:1,dy:0,color:[1,.65,.3],intensity:2,innerCos:.97,outerCos:.88}};
    const paths={gbuffer,hierarchy,dso},captured=p.sourceFromPaths(hierarchy,gbuffer,dso,scene,{});
    if(phase==='encode'){
      await p.update(captured,{enabled:true});change(paths);
      assert.throws(()=>p.encode(stale.device.createCommandEncoder(),{}),/stale/,label+' rejects stale inputs before encode');checks++;
    }else{
      change(paths);await assert.rejects(p.update(captured,{enabled:true}),/stale/,label+' rejects stale inputs before update');checks++;
      check(stale.state.submits===0,label+' cannot submit stale work');
    }
    p.close();
  }
  console.log(JSON.stringify({ok:true,checks,positive,boundary:'CPU/reference and mocked GPU lifecycle only. Actual game capture, thin-occluder visual qualification and physical timing remain mandatory.'}));
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
