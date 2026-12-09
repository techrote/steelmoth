#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const F=require('../engine/webgpu_foliage.js'),G=require('../engine/webgpu_gbuffer.js'),O=require('../engine/webgpu_ownership.js');
let checks=0;const equal=(a,b,label)=>{assert.deepEqual(a,b,label);checks++;};
function fixture(kind,{fail=null,cleanupThrows=false,pixelKind='rgba8'}={}){
  const failure=new Error('injected '+fail),created=[],operations=[];let creates=0,externalDestroyed=0;
  const hit=name=>{operations.push(name);if(fail===name)throw failure;};
  const record={width:8,height:6,handle:{createView(){hit('view');return{};},destroy(){externalDestroyed++;}}};
  const queue={writeBuffer(){hit('write');},submit(){hit('submit');}};
  const device={queue,createBuffer(options){
    hit('create:'+ ++creates);const raw=new ArrayBuffer(options.size),bytes=new Uint8Array(raw);
    for(let i=0;i<bytes.length;i++)bytes[i]=i&255;
    if(kind==='depth')new DataView(raw).setFloat32(0,.625,true);
    if(pixelKind==='rgba16float'){const v=new DataView(raw);[0x3c00,0x3800,0,0x4000].forEach((x,i)=>v.setUint16(i*2,x,true));}
    const b={options,raw,destroys:0,unmaps:0,async mapAsync(){hit('map');},getMappedRange(){hit('range');return raw;},unmap(){this.unmaps++;if(cleanupThrows)throw new Error('cleanup unmap');},destroy(){this.destroys++;bytes.fill(0);if(cleanupThrows)throw new Error('cleanup destroy');}};
    created.push(b);return b;
  },createBindGroup(){hit('bind');return{};},createCommandEncoder(){
    hit('encoder');return{
      copyTextureToBuffer(){hit('copy');},copyBufferToBuffer(){hit('copy');},finish(){hit('finish');return{};},
      beginComputePass(){hit('pass');return{
        setPipeline(){hit('pipeline-bind');},setBindGroup(){hit('group-bind');},
        dispatchWorkgroups(){hit('dispatch');},end(){hit('pass-end');}
      };}
    };
  }};
  const p={device,queue,label:'cleanup',labelPrefix:'cleanup',valid:true,count:2,outputBuffer:{destroy(){externalDestroyed++;}},_record:()=>record,async _depthReadbackPipeline(){hit('pipeline');return{getBindGroupLayout:()=>({})};}};
  const run=()=>kind==='foliage'?F.WebGPUFoliagePass.prototype.readback.call(p):kind==='pixel'?G.WebGPUMaterialGBuffer.prototype._readTexturePixel.call(p,record,-3,90,pixelKind):O.WebGPUOwnershipGBuffer.prototype._readDepthPixel.call(p,-3,90);
  return{run,created,operations,failure,externalDestroyed:()=>externalDestroyed};
}
(async()=>{
  for(const kind of ['foliage','pixel','depth']){
    const normal=fixture(kind),value=await normal.run();
    equal(normal.created.length,kind==='depth'?3:1,kind+': exact temporary allocation count');
    equal(normal.created.every(b=>b.destroys===1),true,kind+': successful read releases every owned buffer once');
    equal(normal.created.filter(b=>b.unmaps===1).length,1,kind+': only mapped readback is unmapped');
    equal(normal.externalDestroyed(),0,kind+': production buffers/textures stay owned by producer');
    if(kind==='foliage')equal(Array.from(value),Array.from({length:96},(_,i)=>i), 'copied foliage bytes survive destruction of mapped storage');
    if(kind==='pixel')equal(value,[0,1,2,3],'RGBA8 bytes survive readback retirement');
    if(kind==='depth')equal(value,.625,'depth scalar survives readback retirement');
    const faults=['create:1','encoder','copy','finish','submit','map','range',...(kind==='depth'?['pipeline','create:2','create:3','write','view','bind','pass','dispatch']:[])];
    for(const fail of faults){
      const f=fixture(kind,{fail});await assert.rejects(f.run,e=>e===f.failure,kind+': preserve '+fail+' failure');checks++;
      equal(f.created.every(b=>b.destroys===1),true,kind+': '+fail+' cleans every partial allocation exactly once');
      equal(f.externalDestroyed(),0,kind+': '+fail+' never destroys borrowed resources');
    }
    const cleanup=fixture(kind,{fail:'map',cleanupThrows:true});await assert.rejects(cleanup.run,e=>e===cleanup.failure,kind+': cleanup cannot replace mapping failure');checks++;
    equal(cleanup.created.every(b=>b.destroys===1),true,kind+': failed cleanup still attempts every owned destruction');
  }
  equal(await fixture('pixel',{pixelKind:'rgba8float'}).run(),[0,1/255,2/255,3/255],'normalized byte decode remains unchanged');
  equal(await fixture('pixel',{pixelKind:'r32uint'}).run(),0x03020100,'object ownership integer decode remains unchanged');
  equal(await fixture('pixel',{pixelKind:'rgba16float'}).run(),[1,.5,0,2],'half-float material decode remains unchanged');
  console.log(JSON.stringify({ok:true,checks,boundary:'Production readback methods under successful copies and fault-injected partial allocations, encode/copy/submit/map/decode failures; no GPU timing or physical qualification claim.'}));
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
