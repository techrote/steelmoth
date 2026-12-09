'use strict';

(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const Resources=root?.SteelMothWebGPUResources||(node?require('./webgpu_resources.js'):null);
  const Ownership=root?.SteelMothWebGPUOwnership||(node?require('./webgpu_ownership.js'):null);
  const Lighting=root?.SteelMothWebGPULighting||(node?require('./webgpu_lighting.js'):null);
  const api=factory(root,Resources,Ownership,Lighting);
  if(node)module.exports=api;
  if(root)root.SteelMothWebGPUAtmosphere=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root,Resources,Ownership,Lighting){
  const SCHEMA='steelmoth-webgpu-atmosphere/v1';
  const FORMAT='rgba16float',PARAM_BYTES=96,MAX_VISIBILITY_VISITS=256,MAX_HIERARCHY_LEVEL=8;
  const QUALITY=Object.freeze({Medium:12,High:16,Ultra:20});
  const DEFAULTS=Object.freeze({enabled:false,quality:'Medium',strength:.06,density:.12,worldScale:1});
  const finite=(v,f=0)=>Number.isFinite(Number(v))?Number(v):f;
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const clone=v=>v==null?v:JSON.parse(JSON.stringify(v));
  const textureUsage=(...names)=>names.reduce((v,n)=>v|Number(root?.GPUTextureUsage?.[n]??({COPY_SRC:1,TEXTURE_BINDING:4,STORAGE_BINDING:8})[n]),0);
  const bufferUsage=(...names)=>names.reduce((v,n)=>v|Number(root?.GPUBufferUsage?.[n]??({MAP_READ:1,COPY_DST:8,UNIFORM:64})[n]),0);
  function normalizeOptions(raw={}){
    const quality=Object.keys(QUALITY).find(n=>n.toLowerCase()===String(raw.quality??'Medium').toLowerCase())||'Medium';
    return{enabled:raw.enabled===true,quality,steps:QUALITY[quality],strength:clamp(finite(raw.strength,DEFAULTS.strength),0,.12),density:clamp(finite(raw.density,DEFAULTS.density),0,.3),worldScale:Ownership.ownershipWorldScale(raw.worldScale),visibilityBudget:clamp(Math.round(finite(raw.visibilityBudget,MAX_VISIBILITY_VISITS)),1,MAX_VISIBILITY_VISITS)};
  }
  function selectCone(scene,settings={}){
    const lights=Lighting.buildCanonicalLights(scene,settings);return lights.find(l=>l.type==='cone'&&l.id===String(scene.playerCone?.id||'light:player-cone:0'))||lights.find(l=>l.type==='cone')||null;
  }
  function sourceStatus(source,options={}){
    const o=normalizeOptions(options),l=source.light;
    if(!o.enabled)return{active:false,reason:'disabled'};
    if(!l)return{active:false,reason:'no-canonical-cone'};
    if(source.shadowLightId!==l.id)return{active:false,reason:'cone-shadow-driver-mismatch'};
    if(!l.position?.every(Number.isFinite)||!l.direction?.every(Number.isFinite)||!Number.isFinite(l.radius)||l.radius<=0||!Number.isFinite(l.intensity)||l.intensity<=0||!Number.isFinite(l.innerCos)||!Number.isFinite(l.outerCos)||!(l.innerCos>l.outerCos)||l.innerCos>1||l.outerCos< -1||!l.color?.every(v=>Number.isFinite(v)&&v>=0)||Math.hypot(...l.direction)<1e-6)return{active:false,reason:'invalid-or-dark-cone'};
    if(l.position[0]<0||l.position[1]<0||l.position[0]>=source.width||l.position[1]>=source.height)return{active:false,reason:'cone-origin-outside-surface'};
    return{active:true,reason:''};
  }
  function parameterBytes(source,options={}){
    const o=normalizeOptions(options),status=sourceStatus(source,o),light=source.light||{},p=light.position||[0,0,0],d=light.direction||[1,0],c=light.color||[0,0,0];
    const bytes=new ArrayBuffer(PARAM_BYTES),u=new Uint32Array(bytes),f=new Float32Array(bytes);
    u.set([source.width,source.height,Math.ceil(source.width/4),Math.ceil(source.height/4)]);
    f.set([finite(p[0]),finite(p[1]),finite(p[2]),Math.max(1,finite(light.radius,1))],4);
    f.set([finite(d[0],1),finite(d[1]),finite(light.innerCos,1),finite(light.outerCos,-1)],8);
    f.set([finite(c[0]),finite(c[1]),finite(c[2]),Math.max(0,finite(light.intensity))],12);
    f.set([o.strength,o.density,o.worldScale,1/4096],16);u.set([status.active?1:0,o.steps,Math.min(MAX_HIERARCHY_LEVEL,Math.max(0,(source.depthLevelViews?.length||1)-1)),o.visibilityBudget],20);
    return new Uint8Array(bytes);
  }
  function smooth(a,b,v){const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);}
  function hashCell(x,y){let n=(Math.imul(x>>>0,374761393)^Math.imul(y>>>0,668265263))>>>0;n=Math.imul(n^(n>>>13),1274126177)>>>0;return((n^(n>>>16))&65535)/65535;}
  function densityAt(x,y){
    const px=x/24,py=y/24,ix=Math.floor(px),iy=Math.floor(py),u=smooth(0,1,px-ix),v=smooth(0,1,py-iy);
    const a=hashCell(ix,iy)*(1-u)+hashCell(ix+1,iy)*u,b=hashCell(ix,iy+1)*(1-u)+hashCell(ix+1,iy+1)*u;
    return .75+(a*(1-v)+b*v)*.5;
  }
  // Independent closed-cell reference for fixtures. The production GPU path
  // below traverses the shared hierarchy instead of scanning this bounding box.
  function segmentCellInterval(a,b,x,y){
    let lo=0,hi=1;
    for(let axis=0;axis<2;axis++){
      const d=b[axis]-a[axis],min=axis===0?x:y,max=min+1;
      if(d===0){if(a[axis]<min||a[axis]>max)return null;continue;}
      const ta=(min-a[axis])/d,tb=(max-a[axis])/d;
      lo=Math.max(lo,Math.min(ta,tb));hi=Math.min(hi,Math.max(ta,tb));
      if(lo>hi)return null;
    }
    return[lo,hi];
  }
  function rayVisibilityReference(source,point,options={},sample=()=>({objectId:0,depth:[1,0]})){
    const o=normalizeOptions(options),a=source.light?.position;
    if(!a||!point?.every(Number.isFinite)||a[0]<0||a[1]<0||point[0]<0||point[1]<0||a[0]>=source.width||a[1]>=source.height||point[0]>=source.width||point[1]>=source.height)return false;
    const emitter=sample(a[0],a[1]).objectId||0;
    const x0=Math.max(0,Math.ceil(Math.min(a[0],point[0]))-1),x1=Math.min(source.width-1,Math.floor(Math.max(a[0],point[0])));
    const y0=Math.max(0,Math.ceil(Math.min(a[1],point[1]))-1),y1=Math.min(source.height-1,Math.floor(Math.max(a[1],point[1])));
    const projected=y=>Ownership.referenceDepthForPixel(y,source.light.position[2]/(64*o.worldScale),'dynamic',0,0,o.worldScale).depth01;
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const interval=segmentCellInterval(a,point,x,y);if(!interval)continue;
      const q=sample(x+.5,y+.5);if(!q.objectId||q.objectId===emitter||!q.depth||q.depth[0]>q.depth[1])continue;
      const ya=a[1]+(point[1]-a[1])*interval[0],yb=a[1]+(point[1]-a[1])*interval[1];
      if(q.depth[0]<=Math.max(projected(ya),projected(yb))+1/4096)return false;
    }
    return true;
  }
  function referenceSample(source,point,options={},sample=()=>({objectId:0,depth:[1,0],macro:0})){
    const o=normalizeOptions(options),status=sourceStatus(source,o);
    if(!status.active||!point?.every(Number.isFinite)||point[0]<0||point[1]<0||point[0]>=source.width||point[1]>=source.height)return[0,0,0];
    const l=source.light,dx=point[0]-l.position[0],dy=point[1]-l.position[1],distance=Math.hypot(dx,dy);
    if(distance<.5||distance>=l.radius)return[0,0,0];
    const edge=smooth(l.outerCos,l.innerCos,(dx*l.direction[0]+dy*l.direction[1])/distance);if(edge<=0)return[0,0,0];
    if(!rayVisibilityReference(source,point,o,sample))return[0,0,0];
    const emitter=sample(l.position[0],l.position[1]).objectId||0;let density=0;
    for(let i=0;i<o.steps;i++){
      const t=(i+1)/o.steps,x=l.position[0]+dx*t,y=l.position[1]+dy*t,q=sample(x,y);
      if(q.macro>.5)return[0,0,0];
      const projected=Ownership.referenceDepthForPixel(y,l.position[2]/(64*o.worldScale),'dynamic',0,0,o.worldScale).depth01;
      if(q.objectId&&q.objectId!==emitter&&q.depth?.[0]<=q.depth?.[1]&&q.depth[0]<=projected+1/4096)return[0,0,0];
      density+=densityAt(x/o.worldScale,y/o.worldScale);
    }
    const energy=clamp(o.strength*o.density*(density/o.steps)*edge*Math.pow(Math.max(0,1-distance/l.radius),.42)*Math.min(1,l.intensity),0,.12);
    return l.color.map(c=>clamp(c*energy,0,.12));
  }
  const COMMON_WGSL=Ownership.PSEUDO_DEPTH_WGSL+`
struct Params{extent:vec4u,light:vec4f,direction:vec4f,colour:vec4f,controls:vec4f,flags:vec4u};
fn beam_depth(p:vec2f,params:Params)->f32{return smOwnershipDepth(p.y/params.controls.z,params.light.z/(SM_MAX_WORLD_Z*params.controls.z),0.0,0.0);}
fn cell_hash(p:vec2u)->f32{var n=(p.x*374761393u)^(p.y*668265263u);n=(n^(n>>13u))*1274126177u;return f32((n^(n>>16u))&65535u)/65535.0;}
fn dust(p:vec2f)->f32{
 let v=p/24.0;let cell=vec2u(floor(max(v,vec2f(0))));let f=fract(v);let t=f*f*(vec2f(3)-2.0*f);
 return .75+.5*mix(mix(cell_hash(cell),cell_hash(cell+vec2u(1,0)),t.x),mix(cell_hash(cell+vec2u(0,1)),cell_hash(cell+vec2u(1,1)),t.x),t.y);
}
`;
  const HIERARCHY_BINDINGS=Array.from({length:MAX_HIERARCHY_LEVEL},(_,i)=>`@group(0) @binding(${i+5}) var hierarchy${i+1}:texture_2d<f32>;`).join('\n');
  const HIERARCHY_LOAD=`fn hierarchy_range(level:u32,p:vec2i)->vec2f {switch level {`+Array.from({length:MAX_HIERARCHY_LEVEL},(_,i)=>`case ${i+1}u:{return textureLoad(hierarchy${i+1},p,0).rg;}`).join('')+`default:{return textureLoad(depthRange,p,0).rg;}}}`;
  const TRACE_WGSL=COMMON_WGSL+`
@group(0) @binding(0) var depthRange:texture_2d<f32>;
@group(0) @binding(1) var objects:texture_2d<u32>;
@group(0) @binding(2) var macroMask:texture_2d<f32>;
@group(0) @binding(3) var<uniform> params:Params;
@group(0) @binding(4) var output:texture_storage_2d<rgba16float,write>;
${HIERARCHY_BINDINGS}
${HIERARCHY_LOAD}
fn segment_cell_interval(a:vec2f,b:vec2f,cell:vec2i)->vec2f {
 var interval=vec2f(0,1);let delta=b-a;let lower=vec2f(cell);let upper=lower+vec2f(1);
 for(var axis=0u;axis<2u;axis++){
  if(delta[axis]==0.0){if(a[axis]<lower[axis]||a[axis]>upper[axis]){return vec2f(1,0);}}
  else {let p=(lower[axis]-a[axis])/delta[axis];let q=(upper[axis]-a[axis])/delta[axis];interval=vec2f(max(interval.x,min(p,q)),min(interval.y,max(p,q)));if(interval.x>interval.y){return vec2f(1,0);}}
 }
 return interval;
}
// Closed-cell adaptive visibility. Coarse ranges only skip provably empty or
// deeper portions; a blocker requires a real SM202 owner at an intersected L0
// cell. The fixed work/stack caps fail closed instead of turning missing work
// into a clear beam. Dust integration remains the independent 12–20 samples.
fn ownership_blocked(endpoint:vec2f,emitter:u32)->bool {
 var stack:array<vec2f,20>;var top=1u;stack[0]=vec2f(0,1);
 let origin=params.light.xy;let delta=endpoint-origin;
 for(var visit=0u;visit<${MAX_VISIBILITY_VISITS}u;visit++){
  if(top==0u){return false;}if(visit>=params.flags.w){return true;}
  top-=1u;let interval=stack[top];let a=origin+delta*interval.x;let b=origin+delta*interval.y;
  let span=max(abs(b.x-a.x),abs(b.y-a.y));let level=min(params.flags.z,u32(ceil(log2(max(span,1.0)))));let cellSize=f32(1u<<level);
  let lower=vec2i(ceil(min(a,b)/cellSize))-vec2i(1);let upper=vec2i(floor(max(a,b)/cellSize));
  let dims=(params.extent.xy+vec2u((1u<<level)-1u))>>vec2u(level);let maxDepth=max(beam_depth(a,params),beam_depth(b,params))+params.controls.w;
  var possible=false;
  // A segment wider than the largest borrowed level must split first.
  if(any(upper-lower>vec2i(2))){possible=true;}
  else {for(var iy=0;iy<3;iy++){for(var ix=0;ix<3;ix++){
   let q=lower+vec2i(ix,iy);if(any(q>upper)||any(q<vec2i(0))||any(q>=vec2i(dims))){continue;}
   let range=hierarchy_range(level,q);if(range.x>range.y||range.x>maxDepth){continue;}
   if(level!=0u){possible=true;continue;}
   let hit=segment_cell_interval(a,b,q);if(hit.x>hit.y){continue;}
   let owner=textureLoad(objects,q,0).x;if(owner==0u||owner==emitter){continue;}
   let hitA=mix(a,b,hit.x);let hitB=mix(a,b,hit.y);
   if(range.x<=max(beam_depth(hitA,params),beam_depth(hitB,params))+params.controls.w){return true;}
  }}}
  if(possible){if(top+2u>20u){return true;}let middle=(interval.x+interval.y)*.5;if(middle<=interval.x||middle>=interval.y){return true;}stack[top]=vec2f(middle,interval.y);stack[top+1u]=vec2f(interval.x,middle);top+=2u;}
 }
 return top!=0u;
}
@compute @workgroup_size(8,8) fn cs_main(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=params.extent.zw)){return;}
 let cell=vec2i(id.xy);let p=min(vec2f(id.xy*4u+vec2u(2))+.5,vec2f(params.extent.xy)-.5);
 if(params.flags.x==0u){textureStore(output,cell,vec4f(0));return;}
 let delta=p-params.light.xy;let distance=length(delta);
 if(distance<.5||distance>=params.light.w){textureStore(output,cell,vec4f(0));return;}
 let edge=smoothstep(params.direction.w,params.direction.z,dot(delta/distance,params.direction.xy));
 if(edge<=0.0){textureStore(output,cell,vec4f(0));return;}
 let emitter=textureLoad(objects,vec2i(params.light.xy),0).x;if(ownership_blocked(p,emitter)){textureStore(output,cell,vec4f(0));return;}var density=0.0;var blocked=false;
 for(var step=0u;step<20u;step++){
  if(step>=params.flags.y){break;}
  let t=f32(step+1u)/f32(params.flags.y);let position=params.light.xy+delta*t;let q=clamp(vec2i(position),vec2i(0),vec2i(params.extent.xy)-vec2i(1));
  let owner=textureLoad(objects,q,0).x;let range=textureLoad(depthRange,q,0).rg;
  if(textureLoad(macroMask,q,0).x>.5||(owner!=0u&&owner!=emitter&&range.x<=range.y&&range.x<=beam_depth(position,params)+params.controls.w)){blocked=true;break;}
  density+=dust(position/params.controls.z);
 }
 if(blocked){textureStore(output,cell,vec4f(0));return;}
 let fade=pow(max(0.0,1.0-distance/params.light.w),.42);
 let energy=clamp(params.controls.x*params.controls.y*(density/f32(params.flags.y))*edge*fade*min(1.0,params.colour.w),0.0,.12);
 textureStore(output,cell,vec4f(clamp(params.colour.rgb*energy,vec3f(0),vec3f(.12)),1));
}`;
  const COMPOSE_WGSL=COMMON_WGSL+`
@group(0) @binding(0) var scattering:texture_2d<f32>;
@group(0) @binding(1) var depthRange:texture_2d<f32>;
@group(0) @binding(2) var objects:texture_2d<u32>;
@group(0) @binding(3) var macroMask:texture_2d<f32>;
@group(0) @binding(4) var<uniform> params:Params;
@vertex fn vs_main(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 let p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));return vec4f(p[i],0,1);
}
@fragment fn fs_main(@builtin(position) frag:vec4f)->@location(0) vec4f{
 if(params.flags.x==0u){return vec4f(0);}
 let p=clamp(vec2i(frag.xy),vec2i(0),vec2i(params.extent.xy)-vec2i(1));let owner=textureLoad(objects,p,0).x;let depth=textureLoad(depthRange,p,0).rg;
 if(textureLoad(macroMask,p,0).x>.5||(owner!=0u&&depth.x<=depth.y&&depth.x<=beam_depth(frag.xy,params)+params.controls.w)){return vec4f(0);}
 let g=(frag.xy-vec2f(2.5))/4.0;let base=vec2i(floor(g));let t=fract(g);var colour=vec3f(0);var sum=0.0;
 for(var y=0;y<2;y++){for(var x=0;x<2;x++){
  let q=base+vec2i(x,y);if(any(q<vec2i(0))||any(q>=vec2i(params.extent.zw))){continue;}
  let full=min(q*4+vec2i(2),vec2i(params.extent.xy)-vec2i(1));let donorOwner=textureLoad(objects,full,0).x;let donorDepth=textureLoad(depthRange,full,0).rg;
  if(donorOwner!=owner||(owner!=0u&&abs(donorDepth.x-depth.x)>.002)){continue;}
  let weight=select(1.0-t.x,t.x,x==1)*select(1.0-t.y,t.y,y==1);colour+=textureLoad(scattering,q,0).rgb*weight;sum+=weight;
 }}
 return vec4f(select(vec3f(0),colour/max(sum,.000001),sum>.000001),0);
}`;
  function producerStamp(p){return[p,p.registry,p.atlas,p.registry?.resources?.size??null,p.registry?.createCount||0,p.registry?.destroyCount||0,p.generation||0,p._generation||0,p.resourceGeneration||0,p.registry?.generation||0,p.updateCount||0,p.buildCount||0,p.renderCount||0,p.ownershipRenderCount||0,p.invalidationCount||0,p.width,p.height];}
  function assertSource(source,device,width,height){
    if(source.width!==width||source.height!==height)throw new Error('Atmosphere source extent changed');
    for(const before of source._stamps||[]){
      const p=before[0],after=producerStamp(p);
      if(p.closed||p.deviceLost||p.valid===false||p.device&&p.device!==device||after.some((v,i)=>v!==before[i]))throw new Error('Atmosphere canonical source became stale');
    }
  }
  class WebGPUAtmosphere{
    constructor(options={}){
      if(!options.device)throw new Error('Atmosphere requires a GPUDevice');
      this.device=options.device;this.queue=options.queue||this.device.queue;this.width=Math.max(1,Math.round(options.width||640));this.height=Math.max(1,Math.round(options.height||360));
      this.registry=new Resources.ResourceRegistry({device:this.device,queue:this.queue,width:this.width,height:this.height,labelPrefix:'NativeAtmosphere'});
      this.pipelines=new Resources.PipelineCache(this.device,{labelPrefix:'NativeAtmosphere'});this.tracePipeline=null;this.composePipeline=null;this.closed=false;this.deviceLost=false;this.valid=false;this.generation=1;this.invalidationCount=0;this.updateCount=0;this.renderCount=0;this.lastInvalidationReason='uninitialized';this._busy=false;this.source=null;this.snapshot=null;
      this.registry.defineTexture('atmosphere:quarter',{format:FORMAT,usage:textureUsage('TEXTURE_BINDING','STORAGE_BINDING','COPY_SRC'),size:{width:Math.ceil(this.width/4),height:Math.ceil(this.height/4),depthOrArrayLayers:1},resizeDependent:false});
      this.registry.defineBuffer('atmosphere:params',{size:PARAM_BYTES,usage:bufferUsage('UNIFORM','COPY_DST')});
      this.view=this.registry.require('atmosphere:quarter').handle.createView();
      const device=this.device;if(device.lost?.then)device.lost.then(()=>{if(this.device===device&&!this.closed){this.deviceLost=true;this.invalidate('device-lost');}});
    }
    _assertOpen(){if(this.closed||this.deviceLost)throw new Error('Atmosphere is closed or device-lost');}
    sourceFromPaths(hierarchy,gbuffer,dso,scene,settings={}){
      this._assertOpen();if(hierarchy.valid===false||dso.valid===false)throw new Error('Atmosphere requires current canonical depth and DSO');
      const g=gbuffer._views(),macro=dso.bindings(),light=selectCone(scene,settings);
      if(!g.objectId||!macro.mask)throw new Error('Atmosphere canonical object/DSO views missing');
      const depthLevelViews=Array.from({length:Math.min(MAX_HIERARCHY_LEVEL+1,hierarchy.levels?.length||1)},(_,i)=>hierarchy.levelView(i));
      const source={width:hierarchy.width,height:hierarchy.height,depthRangeView:depthLevelViews[0],depthLevelViews,objectView:g.objectId,macroMaskView:macro.mask,light,shadowLightId:macro.lightId,_stamps:[gbuffer,hierarchy,dso].map(producerStamp)};
      assertSource(source,this.device,this.width,this.height);return source;
    }
    async _prepare(){
      if(this.tracePipeline&&this.composePipeline)return;
      const compile=async(label,code)=>{const module=this.device.createShaderModule({label,code});if(module.getCompilationInfo){const info=await module.getCompilationInfo(),errors=(info.messages||[]).filter(m=>m.type==='error');if(errors.length)throw new Error('Atmosphere WGSL: '+errors.map(e=>e.message).join('; '));}this._assertOpen();return module;};
      if(!this.tracePipeline)this.tracePipeline=await this.pipelines.getCompute('trace-v1',async(device,label)=>{const module=await compile(label,TRACE_WGSL);return device.createComputePipeline({label,layout:'auto',compute:{module,entryPoint:'cs_main'}});});
      this._assertOpen();
      if(!this.composePipeline)this.composePipeline=await this.pipelines.getRender('compose-v1',async(device,label)=>{const module=await compile(label,COMPOSE_WGSL);return device.createRenderPipeline({label,layout:'auto',vertex:{module,entryPoint:'vs_main'},fragment:{module,entryPoint:'fs_main',targets:[{format:FORMAT,blend:{color:{operation:'add',srcFactor:'one',dstFactor:'one'},alpha:{operation:'add',srcFactor:'zero',dstFactor:'one'}}}]},primitive:{topology:'triangle-list'}});});
      this._assertOpen();
    }
    async update(source,options={}){
      this._assertOpen();if(this._busy)throw new Error('Atmosphere refuses concurrent updates');this._busy=true;const epoch=this.invalidationCount;
      try{
        assertSource(source,this.device,this.width,this.height);await this._prepare();this._assertOpen();if(epoch!==this.invalidationCount)throw new Error('Atmosphere invalidated during preparation');assertSource(source,this.device,this.width,this.height);
        const cfg=normalizeOptions(options),status=sourceStatus(source,cfg),params=this.registry.require('atmosphere:params').handle;
        this.queue.writeBuffer(params,0,parameterBytes(source,cfg));
        const bind=this.device.createBindGroup({layout:this.tracePipeline.getBindGroupLayout(0),entries:[{binding:0,resource:source.depthRangeView},{binding:1,resource:source.objectView},{binding:2,resource:source.macroMaskView},{binding:3,resource:{buffer:params}},{binding:4,resource:this.view},...Array.from({length:MAX_HIERARCHY_LEVEL},(_,i)=>({binding:i+5,resource:source.depthLevelViews?.[Math.min(i+1,source.depthLevelViews.length-1)]||source.depthRangeView}))]});
        const encoder=this.device.createCommandEncoder({label:'NativeAtmosphere:trace'}),pass=encoder.beginComputePass({label:'NativeAtmosphere:bounded-scattering',...(options.timestampWrites?{timestampWrites:options.timestampWrites}:{})});pass.setPipeline(this.tracePipeline);pass.setBindGroup(0,bind);pass.dispatchWorkgroups(Math.ceil(Math.ceil(this.width/4)/8),Math.ceil(Math.ceil(this.height/4)/8));pass.end();this.queue.submit([encoder.finish()]);
        if(options.wait===true)await this.queue.onSubmittedWorkDone();this._assertOpen();if(epoch!==this.invalidationCount)throw new Error('Atmosphere invalidated during update');assertSource(source,this.device,this.width,this.height);
        this.source=source;this.valid=true;this.updateCount++;this.lastInvalidationReason='';this.snapshot={options:cfg,...status,lightId:source.light?.id||null,shadowLightId:source.shadowLightId,temporalHistory:false,depthAuthority:'shared SM-203 hierarchy + exact intersected SM-202 object IDs',visibility:{maxVisits:cfg.visibilityBudget,maxHierarchyLevel:Math.min(MAX_HIERARCHY_LEVEL,(source.depthLevelViews?.length||1)-1),budgetExhaustion:'blocked',privateDepth:false},shadowAuthority:'same-light SM-303 hard DSO mask'};
        return this.diagnostics();
      }catch(error){if(!this.closed)this.invalidate('update-failed');throw error;}
      finally{this._busy=false;if(this.closed)this.close();}
    }
    encode(encoder,targetView){
      this._assertOpen();if(!this.valid||!this.source)throw new Error('Atmosphere output is invalid');assertSource(this.source,this.device,this.width,this.height);
      const source=this.source,params=this.registry.require('atmosphere:params').handle;
      const bind=this.device.createBindGroup({layout:this.composePipeline.getBindGroupLayout(0),entries:[{binding:0,resource:this.view},{binding:1,resource:source.depthRangeView},{binding:2,resource:source.objectView},{binding:3,resource:source.macroMaskView},{binding:4,resource:{buffer:params}}]});
      const pass=encoder.beginRenderPass({label:'NativeAtmosphere:edge-aware-addition',colorAttachments:[{view:targetView,loadOp:'load',storeOp:'store'}]});pass.setPipeline(this.composePipeline);pass.setBindGroup(0,bind);pass.draw(3);pass.end();this.renderCount++;return true;
    }
    outputTexture(){this._assertOpen();if(!this.valid)throw new Error('Atmosphere output is invalid');return this.registry.require('atmosphere:quarter').handle;}
    invalidate(reason='explicit'){this.valid=false;this.source=null;this.snapshot=null;this.invalidationCount++;this.lastInvalidationReason=String(reason);}
    diagnostics(){return{schema:SCHEMA,valid:this.valid,closed:this.closed,deviceLost:this.deviceLost,extent:{width:this.width,height:this.height,quarterWidth:Math.ceil(this.width/4),quarterHeight:Math.ceil(this.height/4)},updateCount:this.updateCount,renderCount:this.renderCount,generation:this.generation,invalidationCount:this.invalidationCount,lastInvalidationReason:this.lastInvalidationReason,snapshot:clone(this.snapshot),resourceDiagnostics:this.registry?.diagnostics?.()||null,policy:'Faint optional bounded flashlight scattering; stable authored-space density, same-cone macro occlusion, canonical depth/owner rejection, no history or hidden diagnostic readback.',qualification:'Native candidate; thin-occluder visual evidence and physical GPU budget remain required. SM-700/701 owner acceptance is not implied.',targetHardwareEvidence:false};}
    close(){this.closed=true;this.valid=false;this.source=null;this.registry?.close();this.pipelines?.clear();this.registry=null;this.tracePipeline=null;this.composePipeline=null;this.view=null;}
  }
  return{SCHEMA,FORMAT,PARAM_BYTES,MAX_VISIBILITY_VISITS,MAX_HIERARCHY_LEVEL,QUALITY,DEFAULTS,normalizeOptions,selectCone,sourceStatus,parameterBytes,densityAt,segmentCellInterval,rayVisibilityReference,referenceSample,TRACE_WGSL,COMPOSE_WGSL,WebGPUAtmosphere};
});
