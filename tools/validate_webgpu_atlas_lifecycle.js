'use strict';
const assert=require('assert'),G=require('../engine/webgpu_gbuffer.js');
let checks=0;
function check(value,message){assert(value,message);checks++;}
function fixture(failure=null,cleanupFault=false){
  const made=[],uploads=[],events=[],old=[0,1,2].map(i=>({old:i,destroyed:false,destroy(){this.destroyed=true;}}));
  const fail=label=>{if(failure===label)throw new Error('injected '+label);};
  const device={
    createTexture(descriptor){
      const index=made.length+1;fail('create-'+index);
      const texture={descriptor,destroyed:false,destroyCount:0,destroy(){this.destroyed=true;this.destroyCount++;if(cleanupFault&&index===1)throw new Error('cleanup-fault');},createView(){return{texture:this};}};
      made.push(texture);events.push('create-'+index);return texture;
    },
    createSampler(descriptor){fail('sampler');events.push('sampler');return{descriptor};}
  };
  const queue={
    copyExternalImageToTexture(source,destination,size){const index=uploads.length+1;uploads.push({source,destination,size});events.push('copy-'+index);fail('copy-'+index);},
    async onSubmittedWorkDone(){events.push('fence');fail('fence');}
  };
  const buffer=Object.create(G.WebGPUMaterialGBuffer.prototype);
  Object.assign(buffer,{device,queue,labelPrefix:'FaultInjection',atlas:{albedo:old[0],normalRoughness:old[1],heightMaterial:old[2],width:4096,height:4096},bindGroup:{old:true},sampler:{old:true},initialize:async function(){return this;},_refreshBindGroup(){fail('bind');events.push('bind');this.bindGroup={atlas:this.atlas};}});
  const images={albedo:{name:'colour',width:4096,height:4096},normalRoughness:{name:'nr',width:4096,height:4096},heightMaterial:{name:'hm',width:4096,height:4096},meta:{source_size:[4096,4096],regions:{kept:[0,0,1,1]}}};
  return{buffer,made,uploads,events,old,images};
}
async function main(){
  for(const failure of ['create-1','create-2','create-3','copy-1','copy-2','copy-3','sampler','bind','fence']){
    const f=fixture(failure);await assert.rejects(f.buffer.setAtlases(f.images),new RegExp('injected '+failure));checks++;
    check(f.made.every(t=>t.destroyed),failure+' destroys every allocated owned handle, including a failed copy target');
    check(f.old.every(t=>t.destroyed),failure+' retires the prior atlas set');
    check(f.buffer.atlas===null&&f.buffer.bindGroup===null,failure+' cannot publish a partial atlas or bind group');
  }
  const cleanup=fixture('copy-2',true);await assert.rejects(cleanup.buffer.setAtlases(cleanup.images),/injected copy-2/);checks++;
  check(cleanup.made.every(t=>t.destroyed),'one throwing destructor cannot prevent cleanup of the remaining allocations');
  const good=fixture();check(await good.buffer.setAtlases(good.images)===good.buffer,'successful upload preserves fluent result');
  check(good.made.length===3&&good.made.every(t=>!t.destroyed),'successful upload keeps exactly three native textures live');
  check(good.old.every(t=>t.destroyed),'successful replacement closes previous textures');
  assert.deepStrictEqual(good.made.map(t=>t.descriptor.format),['rgba8unorm-srgb','rgba8unorm','rgba8unorm']);checks++;
  check(good.made.every(t=>t.descriptor.size.width===4096&&t.descriptor.size.height===4096),'full authored atlas dimensions are preserved');
  check(good.uploads.every((u,i)=>u.source.source===[good.images.albedo,good.images.normalRoughness,good.images.heightMaterial][i]&&u.destination.colorSpace==='srgb'),'uploads use the unchanged original source images and colour-space contract');
  check(good.buffer.atlasMeta===good.images.meta,'material metadata identity is preserved');
  check(good.events.filter(e=>e==='fence').length===1&&good.events.indexOf('fence')>good.events.indexOf('copy-3'),'upload ordering retains one final fence, with no serial-upload policy change');
  good.buffer._destroyAtlases();check(good.made.every(t=>t.destroyed),'ordinary atlas close releases the successfully published handles');
  const dimension=fixture();dimension.images.normalRoughness.width=2048;await assert.rejects(dimension.buffer.setAtlases(dimension.images),/coordinate-identical/);checks++;
  check(dimension.made.length===0&&dimension.old.every(t=>t.destroyed),'dimension failure allocates no partial replacement');
  const missing=fixture();delete missing.images.heightMaterial;await assert.rejects(missing.buffer.setAtlases(missing.images),/requires albedo/);checks++;
  check(missing.made.length===0&&missing.old.every(t=>!t.destroyed),'missing input preserves the prior pre-validation behavior');
  console.log(JSON.stringify({ok:true,checks,boundary:'Fault-injected production setAtlases lifecycle. No graphics settings, atlas pixels or upload serialization changes; not a memory-saving measurement.'}));
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
