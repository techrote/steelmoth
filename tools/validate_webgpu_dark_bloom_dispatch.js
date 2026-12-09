'use strict';
// Producer/buffer contract test. This mock executes tile address selection;
// browser validation remains responsible for actual WGSL execution.
const assert=require('assert');
const H=require('../engine/webgpu_dso.js');
const S=require('../engine/webgpu_dso_hierarchy.js');
const B=require('../engine/webgpu_dark_bloom.js');

function hardPlan(x=80,y=58,empty=false,roomId='tier-dispatch'){
  const width=128,height=96,tileSize=32,columns=4,rows=3;
  const ownerBounds=[x,y,x+14,y+14],shadowDir=[1,0],ownerThrow=28;
  return{schema:H.SNAPSHOT_SCHEMA,roomId,lightId:'cone',grid:{width,height,tileSize,columns,rows,count:columns*rows},
    jobs:empty?[]:[{clusterId:1,ownerObjectId:1,lightId:'cone',lightIdHash:1,memberOffset:0,memberCount:0,flags:0,ownerBounds,shadowDir,ownerThrow,ownerScore:1,sweptBounds:H.sweptBounds(ownerBounds,shadowDir,ownerThrow),clusterBounds:ownerBounds}],
    members:[],tileHeaders:new Uint32Array(columns*rows*2),tileRefs:new Uint32Array(0),diagnostics:{}};
}

function mockDevice(){
  const events=[],buffers=[],device={events,buffers,plan:null,oracle:null};
  device.createBuffer=d=>{const b={...d,bytes:new Uint8Array(d.size),destroyed:false,destroy(){this.destroyed=true;}};buffers.push(b);return b;};
  device.createTexture=d=>({...d,destroy(){this.destroyed=true;},createView(){return{texture:this};}});
  device.createShaderModule=d=>({...d,getCompilationInfo:async()=>({messages:[]})});
  device.createComputePipeline=d=>({...d,getBindGroupLayout:i=>({pipeline:d.label,index:i})});
  device.createBindGroup=d=>d;
  device.queue={
    writeBuffer(buffer,offset,data,dataOffset=0,size=undefined){
      const raw=ArrayBuffer.isView(data)?new Uint8Array(data.buffer,data.byteOffset,data.byteLength):new Uint8Array(data);
      buffer.bytes.set(raw.subarray(dataOffset,size===undefined?raw.length:dataOffset+size),offset);
    },
    submit(commands){for(const command of commands)for(const op of command)op();},
    onSubmittedWorkDone:async()=>{}
  };
  device.createCommandEncoder=()=>{
    const operations=[];
    return{
      clearBuffer(buffer,offset=0,size=buffer.size-offset){operations.push(()=>{buffer.bytes.fill(0,offset,offset+size);events.push({kind:'clear',label:buffer.label});});},
      beginComputePass(desc){
        let bind=null,dispatch=null;
        return{setPipeline(){},setBindGroup(i,b){if(i===0)bind=b;},dispatchWorkgroups(...size){dispatch=size;},end(){operations.push(()=>{
          if(desc.label!=='SteelMothDarkBloom:tier-map')return;
          const get=i=>bind.entries.find(e=>e.binding===i).resource.buffer;
          const tiles=new Uint32Array(get(2).bytes.buffer),params=new Uint32Array(get(4).bytes.buffer),target=new Uint32Array(get(5).bytes.buffer);
          const count=dispatch[0],declared=params[5],scale=params[7],tileSize=Math.max(1,Math.ceil(params[4]/scale));
          assert.strictEqual(declared,count,'tier uniform and dispatch must name the same uploaded list');
          const expected=B.buildTierMap(device.plan).data;
          for(let index=0;index<Math.min(count,declared);index++){
            const tx=tiles[index*4],ty=tiles[index*4+1],span=tiles[index*4+3];
            for(let y=0;y<tileSize;y++)for(let x=0;x<tileSize;x++){
              const px=tx*tileSize+x,py=ty*tileSize+y;if(px>=params[2]||py>=params[3])continue;
              const i=py*params[2]+px;target[i]=span?expected[i]:0;
            }
          }
          events.push({kind:'tier',count,active:device.plan.activeTiles.length});
        });}};
      },
      finish(){return operations;}
    };
  };
  return device;
}

async function main(){
  const device=mockDevice(),hierarchy=new S.WebGPUDSOHierarchy({device,width:128,height:96}),bloom=new B.WebGPUDarkBloom({device,width:128,height:96});
  const depth={levelView:()=>({kind:'canonical-depth'})};
  const cases=[];
  async function frame(name,plan,options={}){
    await hierarchy.update(plan,{wait:false});
    device.plan=hierarchy.snapshot;
    const source=bloom.sourceFromPaths(hierarchy,depth);
    if(options.cpu)delete source.hierarchyBindings;
    const before=device.events.length;
    await bloom.update(source,{wait:false,quality:options.quality});
    const actual=Array.from(new Uint32Array(bloom.registry.require(bloom._name('tiers')).handle.bytes.buffer));
    const expected=Array.from(B.buildTierMap(device.plan).data);
    assert.deepStrictEqual(actual,expected,name+': every tier must equal the independent CPU spatial oracle');
    const latest=device.events.slice(before),tier=latest.find(e=>e.kind==='tier');
    if(!options.cpu&&hierarchy.lastDispatchTileCount>0){
      assert(tier,name+': canonical uploaded tile list uses GPU tier pass');
      assert.strictEqual(tier.count,hierarchy.lastDispatchTileCount,name+': use uploaded dispatch count');
      assert(latest.findIndex(e=>e.kind==='clear')<latest.findIndex(e=>e.kind==='tier'),name+': clear precedes tier writes');
    }
    const active=expected.filter(v=>v!==0).length;
    cases.push({name,activePixels:active,activeTiles:device.plan.activeTiles.length,dispatchTiles:hierarchy.lastDispatchTileCount,tierSource:bloom.snapshot.diagnostics.tierSource});
    return{actual,expected};
  }
  await frame('cold off-origin island',hardPlan());
  assert(hierarchy.lastDispatchTileCount>hierarchy.snapshot.activeTiles.length,'cold frame must include inactive clear tiles');
  await frame('moving island clears previous tiles',hardPlan(2,12));
  await frame('disappearing island clears all tiers',hardPlan(2,12,true));
  await frame('CPU tier fallback at distant island',hardPlan(86,72),{cpu:true});
  // Simulate the CPU source and the canonical hierarchy being resynchronized
  // independently. The old CPU tier island lies outside the next GPU list.
  hierarchy.previousTiles=new Set();hierarchy.initialized=true;
  await frame('CPU to GPU transition clears outside dispatch',hardPlan(2,12));
  hierarchy.invalidate('room-change');
  await frame('room reset restores cold full-list contract',hardPlan(74,68,false,'next-room'));
  bloom.invalidate('explicit');hierarchy.invalidate('explicit');
  await frame('explicit invalidation restores tier coverage',hardPlan(42,38,false,'next-room'));
  // A steady scene keeps buffer identities and small parameter bytes. Queue
  // uploads and bind-group construction are unnecessary when those inputs match.
  await frame('steady warm tier list',hardPlan(42,38,false,'next-room'));
  const reusedBefore=bloom.diagnostics();
  await frame('steady identical parameters',hardPlan(42,38,false,'next-room'));
  const reusedAfter=bloom.diagnostics();
  assert.strictEqual(reusedAfter.uploadCount,reusedBefore.uploadCount,'identical uniforms and GPU tiers need no queue upload');
  assert.strictEqual(reusedAfter.tierBindCreates,reusedBefore.tierBindCreates,'unchanged tier buffer identities reuse one bind group');
  assert.strictEqual(reusedAfter.tierBindReuses,reusedBefore.tierBindReuses+1);
  assert.strictEqual(reusedAfter.uniformUploadReuses,reusedBefore.uniformUploadReuses+2);
  await frame('quality change uploads changed radius parameters',hardPlan(42,38,false,'next-room'),{quality:'Low'});
  assert.strictEqual(bloom.uploadCount,reusedAfter.uploadCount+1,'quality changes update the actual packed parameter buffer');
  const param=bloom.registry.require(bloom._name('params')).handle;
  const bytes=new Float32Array(param.bytes.buffer);assert.strictEqual(bytes[6],B.qualitySettings('Low').farRadius);
  const oldWrite=device.queue.writeBuffer,previous=bloom.uniformUploads.get('params'),different=param.bytes.slice();different[0]^=1;
  device.queue.writeBuffer=()=>{throw new Error('upload failed');};
  assert.throws(()=>bloom._writeUniform('params',different),/upload failed/);
  assert.strictEqual(bloom.uniformUploads.get('params'),previous,'failed queue writes cannot publish cache state');device.queue.writeBuffer=oldWrite;
  const oldTierBind=bloom.tierBindCache.bind;bloom.resize(160,120);
  await frame('surface recreation retires cached bindings',hardPlan(42,38,false,'next-room'));
  assert.notStrictEqual(bloom.tierBindCache.bind,oldTierBind,'replacement buffers need replacement bind groups');
  const binds=hierarchy.bindings();
  assert.strictEqual(binds.activeTileCount,hierarchy.snapshot.activeTiles.length);
  assert.strictEqual(binds.dispatchTileCount,hierarchy.lastDispatchTileCount);
  bloom.close();hierarchy.close();
  assert(device.buffers.every(b=>b.destroyed),'all tier/hierarchy buffers are released');
  console.log(JSON.stringify({ok:true,checks:cases.length+14,cases,evidenceBoundary:'CPU/mock command execution of the canonical producer tile-buffer contract; not WGSL or physical GPU qualification.'}));
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});

