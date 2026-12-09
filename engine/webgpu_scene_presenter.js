'use strict';

(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.SteelMothWebGPUScenePresenter=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){
  const SCHEMA='steelmoth-webgpu-scene-presenter/v1';
  const WORLD_FORMAT='rgba16float';
  const clone=v=>v==null?v:JSON.parse(JSON.stringify(v));
  const finite=(v,f=0)=>Number.isFinite(Number(v))?Number(v):f;
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const usage=(kind,...names)=>names.reduce((v,n)=>v|Number(root?.[kind]?.[n]||0),0);
  const Transform=root?.SteelMothRenderTransform||((typeof module==='object'&&module.exports)?require('./render_transform.js'):null);
  const PseudoDepth=root?.SteelMothPseudoDepth||((typeof module==='object'&&module.exports)?require('./pseudo_depth.js'):null);
  const FoliageMaterial=root?.SteelMothWebGPUFoliage||((typeof module==='object'&&module.exports)?require('./webgpu_foliage.js'):null);
  const required=()=>({
    Scene:root?.SteelMothRenderScene,Pseudo:root?.SteelMothPseudoDepth,Ownership:root?.SteelMothWebGPUOwnership,
    Depth:root?.SteelMothWebGPUDepthHierarchy,Lighting:root?.SteelMothWebGPULighting,Shadows:root?.SteelMothWebGPULocalShadows,
    Transparent:root?.SteelMothWebGPUTransparentFX,Post:root?.SteelMothWebGPUPost,Occluders:root?.SteelMothWebGPUOccluders,
    Clusters:root?.SteelMothWebGPUClusters,Dominance:root?.SteelMothWebGPUDominance,DSO:root?.SteelMothWebGPUDSO,
    DSOHierarchy:root?.SteelMothWebGPUDSOHierarchy,Bloom:root?.SteelMothWebGPUDarkBloom,BloomTemporal:root?.SteelMothWebGPUDarkBloomTemporal,
    Visibility:root?.SteelMothWebGPUVisibility,Water:root?.SteelMothWebGPUWater,Foliage:root?.SteelMothWebGPUFoliage,
    Ordering:root?.SteelMothWebGPUOrdering,Quality:root?.SteelMothWebGPUQuality,Effects:root?.SteelMothWebGPUSceneEffects,NightGrade:root?.SteelMothWebGPUNightGrade
  });

  function waterCoverageFromRGBA(rgba,width,height){
    if(!Number.isInteger(width)||width<1||!Number.isInteger(height)||height<1||!rgba||rgba.length!==width*height*4)throw new RangeError('SM-505 water coverage requires exact RGBA pixels and positive integer dimensions');
    // Match the retained WebGL2 white-mask rule; RGB is not one pixel per byte.
    const coverage=new Uint8Array(width*height);
    for(let i=0;i<coverage.length;i++)coverage[i]=(rgba[i*4+3]>20&&rgba[i*4]>20)?1:0;
    return coverage;
  }

  function scaleScene(scene,width,height,pseudo=null,lighting=null,transform=Transform){
    const out=clone(scene),logical=scene?.frame?.logicalSize||[640,360],sx=width/Math.max(1,finite(logical[0],640)),sy=height/Math.max(1,finite(logical[1],360)),ss=Math.min(sx,sy);
    out.frame={...(out.frame||{}),logicalSize:[width,height]};
    out.settings={...(out.settings||{}),worldScale:finite(scene?.settings?.worldScale,1)*ss,materialHeightScaleY:finite(scene?.settings?.materialHeightScaleY,1)*sy};
    for(const s of out.sprites||[]){const t=s.transform||{},rx=s.root?finite(s.root.x,finite(t.x)):null,ry=s.root?finite(s.root.y,finite(t.y)):null;
      if(s.category==='static'&&!s.rasterAnchorResolved&&['bottom','top'].includes(s.root?.anchorMode)){
        if(!transform?.rasterCenter)throw new Error('SM-505 static raster requires the shared frame transform');
        const center=transform.rasterCenter({x:t.x,y:t.y,w:t.w,h:t.h,anchor:s.root.anchorMode,rotation:t.rotation,flip:t.flip,subrect:s.subrect});t.x=center.x;t.y=center.y;s.rasterAnchorResolved=true;
      }
      // Canonical depth keys use authored units; native XY is a sampling extent.
      if(pseudo?.projectSpriteFragment){const previous=finite(scene?.settings?.worldScale,1),logical=previous===1?s:{...s,transform:{...t,x:finite(t.x)/previous,y:finite(t.y)/previous,w:t.w==null?undefined:t.w/previous,h:t.h==null?undefined:t.h/previous},root:s.root?{...s.root,x:rx/previous,y:ry/previous}:undefined};const p=pseudo.projectSpriteFragment(logical,{u:.5,v:1,localHeight:0,alpha:s.style?.alpha??1});if(Number.isFinite(p?.depth01))s.depth01=p.depth01}
      t.x=finite(t.x)*sx;t.y=finite(t.y)*sy;if(t.w!=null)t.w=finite(t.w)*sx;if(t.h!=null)t.h=finite(t.h)*sy;if(s.root){s.root.x=rx*sx;s.root.y=ry*sy}
      if(s.sway!=null)s.sway=finite(s.sway)*sx;
    }
    // Cone lights carry their reach in `range`, while point lights use `radius`.
    // Both are logical world distances and must follow the derived native extent.
    // Resolve omitted elevations through SM-204 while they are still in logical
    // units. Deferring the default until after scaling leaves e.g. cone Z at 22
    // native pixels while its position/range/material height use scaled units.
    // The optional API preserves existing utility callers without duplicating
    // SM-204's group/cone defaults in this presentation adapter.
    const scaleLight=l=>{const z=typeof lighting?.lightElevation==='function'?lighting.lightElevation(l):l.z;l.x*=sx;l.y*=sy;if(z!=null)l.z=z*ss;if(l.radius!=null)l.radius*=ss;if(l.range!=null)l.range*=ss};
    for(const l of out.lights||[])scaleLight(l);
    for(const o of out.occluders||[]){
      if(Array.isArray(o.bounds))o.bounds=[o.bounds[0]*sx,o.bounds[1]*sy,o.bounds[2]*sx,o.bounds[3]*sy];
      if(Array.isArray(o.rect))o.rect=[o.rect[0]*sx,o.rect[1]*sy,o.rect[2]*sx,o.rect[3]*sy];
      if(Array.isArray(o.zRange))o.zRange=o.zRange.map(z=>z*ss);
      if(o.root){o.root.x*=sx;o.root.y*=sy}
      for(const k of ['x','rootX','shadowContactX','shadowContactOffsetX'])if(o[k]!=null)o[k]*=sx;
      for(const k of ['y','contactY','rootY','shadowContactY','shadowContactOffsetY'])if(o[k]!=null)o[k]*=sy;
      if(o.shadowContact){for(const k of ['x','offsetX'])if(o.shadowContact[k]!=null)o.shadowContact[k]*=sx;for(const k of ['y','offsetY'])if(o.shadowContact[k]!=null)o.shadowContact[k]*=sy}
      if(Array.isArray(o.sections))for(const q of o.sections){if(q.z!=null)q.z*=ss;for(const k of ['a','b'])if(Array.isArray(q[k]))q[k]=[q[k][0]*sx,q[k][1]*sy]}
    }
    const scaleOverlay=o=>{if(o){if(o.x!=null)o.x*=sx;if(o.y!=null)o.y*=sy}};
    scaleOverlay(out.overlays?.guide);scaleOverlay(out.overlays?.objectiveMarker);if(out.playerCone)scaleLight(out.playerCone);
    for(const p of out.proceduralLayers||[])if(p.kind==='effects'&&Array.isArray(p.descriptor))for(const e of p.descriptor){if(e.x!=null)e.x*=sx;if(e.y!=null)e.y*=sy;for(const k of ['radius','size','length'])if(e[k]!=null)e[k]*=ss}
    return{scene:out,scale:{x:sx,y:sy,uniform:ss}};
  }

  function scaleFoliageInstances(instances,scale){
    return (instances||[]).map(q=>({...q,worldScale:scale.uniform,authoredHeight:finite(q.authoredHeight,finite(q.h)),x:finite(q.x)*scale.x,rootY:finite(q.rootY)*scale.y,w:finite(q.w)*scale.x,h:finite(q.h)*scale.y}));
  }

  function capturedWaterFrame(scene){
    const value=scene?.frame?.water;
    if(value==null)return{timeSeconds:finite(scene?.frame?.timeMs)/1000,ripples:[]};
    if(value.schema!=='steelmoth-gameplay-water-frame/v1'||value.source!=='original-gameplay-water'||
       value.roomId!==String(scene.frame.roomId)||!Number.isFinite(value.timeSeconds)||
       typeof value.sourceSignature!=='string'||!value.sourceSignature.startsWith(value.roomId+'|')||
       !Array.isArray(value.ripples)||value.ripples.length>12)
      throw new Error('SM-505 invalid captured gameplay water identity');
    for(const ripple of value.ripples)if(!['x','y','age','life','radius','amplitude','foam'].every(key=>Number.isFinite(ripple[key])))
      throw new Error('SM-505 invalid captured gameplay water ripple');
    return clone(value);
  }

  function capturedFoliageFrame(scene,maxInstances=208){
    const value=scene?.frame?.foliage;if(value==null)return null;
    if(value.schema!=='steelmoth-gameplay-foliage-frame/v1'||value.source!=='original-gameplay-foliage'||
       value.roomId!==String(scene.frame.roomId)||!Number.isInteger(value.quality)||value.quality<0||value.quality>3||
       typeof value.descriptorSignature!=='string'||!value.descriptorSignature.startsWith(value.roomId+'|')||
       value.descriptorKey!==value.descriptorSignature+'|q:'+value.quality||!Number.isFinite(value.timeSeconds)||
       !Array.isArray(value.instances)||value.instances.length>maxInstances)
      throw new Error('SM-505 invalid captured gameplay foliage identity');
    for(const p of value.instances){
      if(!['x','rootY','w','h','flags'].every(k=>Number.isFinite(p[k]))||
         !Array.isArray(p.uv)||p.uv.length!==4||!p.uv.every(Number.isFinite))
        throw new Error('SM-505 invalid captured gameplay foliage instance');
    }
    if(!Array.isArray(value.sources)||value.sources.length>8)throw new Error('SM-505 invalid captured foliage interaction count');
    for(const source of value.sources){
      if(!['x','y','vx','vy','radius','strength','halfW','halfH'].every(k=>Number.isFinite(source[k])))throw new Error('SM-505 invalid captured foliage interaction');
      for(const key of ['recoveryA','recoveryB'])if(!source[key]||!['x','y','age','strength'].every(k=>Number.isFinite(source[key][k])))throw new Error('SM-505 invalid captured foliage recovery');
    }
    return clone(value);
  }

  function atlasMetaFromLegacy(atlas){
    const regions={};for(const [name,r] of Object.entries(atlas?.s||{}))regions[name]=[r.x,r.y,r.w,r.h];
    return{source_size:[atlas?.canvas?.width||512,atlas?.canvas?.height||256],regions};
  }

  function nativeOwnershipAtlas(atlas,scaleY=1){
    if(scaleY===1)return atlas;
    // Scale the authored base BEFORE the accepted material-factor clamp.
    return{...atlas,world_scale:finite(atlas?.world_scale,.18)*scaleY};
  }

  function nativeClusterOptions(scale,clusters){
    const out={},defaults=clusters?.DEFAULTS||{};
    for(const key of ['adjacencyPx','crossClassAdjacencyPx','groundYThreshold','depthProximity','zProximity'])if(defaults[key]!=null)out[key]=defaults[key]*scale;
    if(defaults.tinyConnectorArea!=null)out.tinyConnectorArea=defaults.tinyConnectorArea*scale*scale;
    return out;
  }

  function frameScene(scene,predicate,{procedural=false,overlays=false}={}){
    return{...scene,sprites:(scene.sprites||[]).filter(predicate),proceduralLayers:procedural?(scene.proceduralLayers||[]):(scene.proceduralLayers||[]).filter(p=>p.kind!=='effects'),overlays:overlays?scene.overlays:{guide:null,objectiveMarker:null}};
  }

  // A merged SM-307 mask has no per-light identity. Stream only the bounded
  // affected drivers; batch remaining lights with neutral direct visibility.
  function visibilityLightPlan(scene,settings,lighting,shadows,macroLightId=null){
    const lights=lighting.buildCanonicalLights(scene,settings),ids=lights.map(l=>l.id),known=new Set(ids);
    const selfIds=new Set(shadows.selectSelfShadowLights(scene,settings).map(l=>l.id));
    const contactId=settings.lighting!==false&&settings.contactShadows!==false?shadows.selectContactLight(scene,settings,scene.frame?.logicalSize).id:null;
    const macroId=settings.lighting!==false&&settings.shadows!==false&&known.has(macroLightId)?macroLightId:null;
    const batches=[],neutral=[];
    for(const id of ids){const selfShadow=selfIds.has(id),contactShadow=id===contactId,macro=id===macroId;
      if(selfShadow||contactShadow||macro)batches.push({ids:[id],selfShadow,contactShadow,macro});else neutral.push(id);
    }
    if(neutral.length||!batches.length)batches.push({ids:neutral,selfShadow:false,contactShadow:false,macro:false});
    return{canonicalIds:ids,selfReconstruction:settings.selfShadowReconstruction!==false,macroLightId:macroId,selfLightIds:[...selfIds],contactLightId:known.has(contactId)?contactId:null,batches};
  }

  function lightSubset(scene,ids){
    const wanted=new Set(ids),cone=scene.playerCone;
    return{...scene,lights:(scene.lights||[]).filter(l=>wanted.has(String(l.id))),playerCone:cone&&wanted.has(String(cone.id||'light:player-cone:0'))?cone:null};
  }

  function macroLightDriver(scene,settings,lighting,shadows,dominance=null){
    const canonical=lighting.buildCanonicalLights(scene,settings);if(!canonical.length)return null;
    const preferred=shadows.selectContactLight(scene,settings,scene.frame?.logicalSize).id;
    const available=dominance?new Set((dominance.records||[]).map(r=>r.lightId)):null;
    const chosen=canonical.find(l=>l.id===preferred&&(!available||available.has(l.id)))||canonical.find(l=>!available||available.has(l.id));
    if(!chosen)return null;
    return (scene.lights||[]).find(l=>String(l.id)===chosen.id)||(scene.playerCone&&String(scene.playerCone.id||'light:player-cone:0')===chosen.id?scene.playerCone:null);
  }

  const COMPOSITE_WGSL=`
@group(0) @binding(0) var samp:sampler;
@group(0) @binding(1) var aTex:texture_2d<f32>;
@group(0) @binding(2) var bTex:texture_2d<f32>;
struct V{@builtin(position) p:vec4f,@location(0) uv:vec2f};
@vertex fn vs(@builtin(vertex_index) i:u32)->V{let p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));var o:V;o.p=vec4f(p[i],0,1);o.uv=vec2f((p[i].x+1.0)*.5,(1.0-p[i].y)*.5);return o;}
@fragment fn opaque(in:V)->@location(0) vec4f{let bg=textureSampleLevel(aTex,samp,in.uv,0);let lit=textureSampleLevel(bTex,samp,in.uv,0);return vec4f(lit.rgb+bg.rgb*(1.0-lit.a),1);}
@fragment fn overlay(in:V)->@location(0) vec4f{let a=textureSampleLevel(aTex,samp,in.uv,0);let layoutKeep=textureSampleLevel(bTex,samp,in.uv,0);return a+layoutKeep*0.0;}
`;

  // Compatibility background receives lighting without claiming sprite ownership.
  // ID/depth are read-only; occupied material pixels are never touched.
  const BACKGROUND_RECEIVER_WGSL=`
@group(0) @binding(0) var nearestSampler:sampler;
@group(0) @binding(1) var background:texture_2d<f32>;
@group(0) @binding(2) var owner:texture_2d<u32>;
struct V{@builtin(position) p:vec4f,@location(0) uv:vec2f};
@vertex fn vs(@builtin(vertex_index) i:u32)->V{
 let positions=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));let p=positions[i];
 var o:V;o.p=vec4f(p,0,1);o.uv=vec2f((p.x+1)*.5,(1-p.y)*.5);return o;
}
struct Material{@location(0) g0:vec4f,@location(1) g1:vec4f,@location(2) g2:vec4f};
@fragment fn fs(in:V)->Material{
 if(textureLoad(owner,vec2i(in.p.xy),0).x!=0u){discard;}
 var m:Material;m.g0=textureSampleLevel(background,nearestSampler,in.uv,0);
 m.g1=vec4f(.5,.5,1,.88);m.g2=vec4f(0,0,1,0);return m;
}`;

  const FOLIAGE_RASTER_WGSL=`
${FoliageMaterial.materialPaletteWGSL()}
struct Raster{rootSize:vec4f,uv:vec4f,profile:vec4f};
struct Lit{color:vec4f,state:vec4f,ids:vec4u};
struct Params{extentMode:vec4f};
@group(0) @binding(0) var<storage,read> raster:array<Raster>;
@group(0) @binding(1) var<storage,read> lit:array<Lit>;
@group(0) @binding(2) var atlas:texture_2d<f32>;
@group(0) @binding(3) var samp:sampler;
@group(0) @binding(4) var<uniform> params:Params;
struct O{@builtin(position) p:vec4f,@location(0) uv:vec2f,@location(1) color:vec4f,@location(2) @interpolate(flat) front:f32,@location(3) @interpolate(flat) category:u32};
@vertex fn vs(@builtin(vertex_index) vi:u32,@builtin(instance_index) ii:u32)->O{
 let corners=array<vec2f,6>(vec2f(-.5,0),vec2f(.5,0),vec2f(-.5,1),vec2f(-.5,1),vec2f(.5,0),vec2f(.5,1));
 let rows=array<f32,6>(0.0,.25,.40,.60,.80,1.0);let corner=corners[vi%6u];let band=vi/6u;let q=vec2f(corner.x,mix(rows[band],rows[band+1u],corner.y));let r=raster[ii];let s=lit[ii];let bend=bitcast<f32>(s.ids.z);let root=r.rootSize.xy;let size=r.rootSize.zw;
 let t=clamp((q.y-r.profile.x)/max(.0001,1.0-r.profile.x),0.0,1.0);var weight=pow(t*t*(3.0-2.0*t),r.profile.y);let quality=u32(r.profile.z);if(quality==0u||q.y<=r.profile.x){weight=0.0;}else if(quality==1u){weight=select(select(1.0,.52,weight<.72),.16,weight<.32);}else if(quality==2u){weight=select(select(select(1.0,.76,weight<.82),.48,weight<.52),.12,weight<.20);}
 let x=root.x+q.x*size.x+bend*weight;let y=root.y-q.y*size.y;let mode=u32(params.extentMode.z+.5);let layerOffset=select(0.0,-${Number(PseudoDepth.LAYER_STRIDE).toFixed(1)},mode==0u);let worldScale=max(params.extentMode.w,.0001);let depth=clamp((${Number(PseudoDepth.DEPTH_KEY_MAX).toFixed(1)}-(layerOffset+root.y/worldScale))/${Number(PseudoDepth.DEPTH_KEY_MAX-PseudoDepth.DEPTH_KEY_MIN).toFixed(1)},0.0,1.0);var o:O;o.p=vec4f(x/params.extentMode.x*2.0-1.0,1.0-y/params.extentMode.y*2.0,depth,1);
 o.uv=mix(r.uv.xy,r.uv.zw,vec2f(select(q.x+.5,.5-q.x,r.profile.w>.5),1.0-q.y));o.color=vec4f(s.color.rgb/smFoliageMaterialPalette(s.ids.y),s.color.a);o.front=bitcast<f32>(s.ids.w);o.category=s.ids.y;return o;
}
@fragment fn fs(in:O)->@location(0) vec4f{
 let mode=u32(params.extentMode.z+.5);let fine=in.category==1u;if((mode==0u&&!fine)||(mode==1u&&(fine||in.front>=.5))||(mode==2u&&(fine||in.front<.5))){discard;}
 let t=textureSample(atlas,samp,in.uv);if(t.a<.02){discard;}return vec4f(t.rgb*in.color.rgb,t.a*in.color.a);
}`;

  class WebGPUScenePresenter{
    constructor(options={}){
      this.root=options.root||root;this.game=options.game;this.manager=options.manager;this.onFailure=options.onFailure||(()=>{});
      if(!this.game?.renderer||!this.manager?.device)throw new Error('SM-505 presenter requires game renderer and initialized WebGPU manager');
      this.api=options.api||required();this.device=this.manager.device;this.queue=this.device.queue;this.canvas=null;this.context=null;this.width=0;this.height=0;this.ready=false;this.closed=false;this.pending=null;this.rendering=false;this.submittedFrames=0;this.completedFrames=0;this.waitingForGPU=false;this.presentedFrames=0;this.droppedFrames=0;this.lastRoomId=null;this.lastError=null;this.lastPlan=null;this.lastSourceRevision={background:null,water:null};this.presentationInputCache=null;this.resources=[];
    }
    _assertOpen(){if(this.closed){const error=new Error('SM-505 presenter is closed');error.name='SM505PresenterClosedError';throw error}}
    async _completeFrame(){
      this.submittedFrames=(this.submittedFrames||0)+1;
      if(typeof this.queue.onSubmittedWorkDone!=='function')throw new Error('SM-505 presentation requires GPU completion/backpressure support');
      const started=typeof performance!=='undefined'?performance.now():Date.now();this.waitingForGPU=true;
      try{await this.queue.onSubmittedWorkDone();this._assertOpen();this.completedFrames=(this.completedFrames||0)+1;this.presentedFrames++}
      finally{this.waitingForGPU=false;this.lastHostCompletionWaitMs=(typeof performance!=='undefined'?performance.now():Date.now())-started}
    }
    _assertApi(){for(const [name,value] of Object.entries(this.api))if(!value)throw new Error(`SM-505 missing staged renderer dependency: ${name}`)}
    _extent(){const r=this.game.renderer;return{width:Math.max(2,Math.round(r.nativeW||this.game.canvas?.width||640)),height:Math.max(2,Math.round(r.nativeH||this.game.canvas?.height||360))}}
    _makeCanvas(){
      const doc=this.root?.document,c=doc?.createElement?.('canvas');if(!c)throw new Error('SM-505 presentation canvas unavailable');c.id='webgpuPresentation';c.setAttribute?.('aria-hidden','true');Object.assign(c.style||{},{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',display:'block'});
      const frame=this.game.canvas?.parentNode;if(!frame?.insertBefore)throw new Error('SM-505 game frame unavailable');frame.insertBefore(c,this.game.canvas.nextSibling);return c;
    }
    async initialize(){
      this._assertOpen();
      try{
        this._assertApi();const e=this._extent();this.width=e.width;this.height=e.height;this.canvas=this._makeCanvas();this.canvas.width=this.width;this.canvas.height=this.height;this.context=this.canvas.getContext?.('webgpu');if(!this.context)throw new Error('SM-505 WebGPU presentation context unavailable');
        await this._buildValidatedResources();this._assertOpen();this.ready=true;return this;
      }catch(error){
        // An awaited producer may finish allocating after close(); clean it again.
        if(this.closed)this._closeResources();else this.close();throw error;
      }
    }
    async _buildValidatedResources(){
      this._assertOpen();const scoped=typeof this.device.pushErrorScope==='function'&&typeof this.device.popErrorScope==='function';let buildError=null,validationError=null;
      if(scoped)this.device.pushErrorScope('validation');
      try{this.context.configure({device:this.device,format:this.manager.format,alphaMode:'opaque',colorSpace:'srgb'});await this._buildResources()}
      catch(error){buildError=error}
      // Pop even when an awaited producer fails or close() cancels construction.
      // A successful JS callback is insufficient: invalid GPU objects can report
      // errors asynchronously through the scope instead of throwing immediately.
      if(scoped)try{validationError=await this.device.popErrorScope()}catch(error){if(!buildError)buildError=error}
      if(buildError)throw buildError;
      if(validationError)throw new Error(`SM-505 presenter resource validation failed: ${validationError.message||validationError}`);
      this._assertOpen();
    }
    async _buildResources(){
      this._assertOpen();const A=this.api,d=this.device,w=this.width,h=this.height,q=this.queue,manifest=this.game.art?.manifest||{};
      this.gb=new A.Ownership.WebGPUOwnershipGBuffer({device:d,width:w,height:h,maxInstances:4096,labelPrefix:'SM505GBuffer'});await this.gb.setAtlases({albedo:this.game.art.img,normalRoughness:this.game.art.materialNRImg,heightMaterial:this.game.art.materialHMImg,meta:manifest});this._assertOpen();
      this.depth=new A.Depth.WebGPUDepthHierarchy({device:d,queue:q,width:w,height:h,labelPrefix:'SM505Depth'});
      this.shadows=new A.Shadows.WebGPULocalShadows({device:d,width:w,height:h,registry:this.gb.registry,pipelines:this.gb.pipelines,labelPrefix:'SM505Shadows'});
      this.lighting=new A.Lighting.WebGPUDeferredLighting({device:d,width:w,height:h,registry:this.gb.registry,pipelines:this.gb.pipelines,labelPrefix:'SM505Lighting'});await this.shadows.initialize();this._assertOpen();await this.shadows.initializeSelfReconstruction();this._assertOpen();await this.lighting.initialize();this._assertOpen();await this.lighting.initializeStreamedDirect();this._assertOpen();
      this.occ=new A.Occluders.WebGPUOccluderBins({device:d,width:w,height:h,maxOccluders:512,maxPerTile:32,maxTileRefs:16384});
      this.clusters=new A.Clusters.WebGPUOccluderClusters({device:d,width:w,height:h,maxClusters:512,maxMembers:512,maxCandidatePairs:4096,maxCandidatePerTile:32});
      this.dominance=new A.Dominance.WebGPUDominantOccluders({device:d,maxDominanceRecords:512});
      this.dso=new A.DSO.WebGPUDSOHardCore({device:d,width:w,height:h,maxJobs:512,maxMembers:512,maxTileRefs:16384});
      this.dsoHierarchy=new A.DSOHierarchy.WebGPUDSOHierarchy({device:d,width:w,height:h,maxJobs:512,maxMembers:512,maxTileRefs:16384});
      this.bloom=new A.Bloom.WebGPUDarkBloom({device:d,width:w,height:h,quality:'Medium'});this.bloomTemporal=new A.BloomTemporal.WebGPUDarkBloomTemporal({device:d,width:w,height:h});this.visibility=new A.Visibility.WebGPUVisibilityComposition({device:d,width:w,height:h});
      this.effects=new A.Effects.WebGPUSceneEffects({device:d,queue:q,width:w,height:h,root:this.root});
      this.water=new A.Water.WebGPUWaterPass({device:d,queue:q,width:w,height:h});await this.water.initialize();this._assertOpen();
      this.foliageAuthority=new A.Foliage.FoliageFrameAuthority(manifest);this.foliage=new A.Foliage.WebGPUFoliagePass(d,{width:w,height:h,label:'SM505Foliage'});
      this.post=new A.Post.WebGPUPost({device:d,width:w,height:h,intermediateFormat:WORLD_FORMAT,outputFormat:this.manager.format,labelPrefix:'SM505Post'});await this.post.initialize();this._assertOpen();
      this.fx={worldLegacy:new A.Transparent.WebGPUTransparentFX({device:d,width:w,height:h,format:WORLD_FORMAT,labelPrefix:'SM505WorldLegacy'}),worldHd:new A.Transparent.WebGPUTransparentFX({device:d,width:w,height:h,format:WORLD_FORMAT,sampleFilter:'nearest',labelPrefix:'SM505WorldHD'}),topLegacy:new A.Transparent.WebGPUTransparentFX({device:d,width:w,height:h,format:this.manager.format,labelPrefix:'SM505TopLegacy'}),topHd:new A.Transparent.WebGPUTransparentFX({device:d,width:w,height:h,format:this.manager.format,sampleFilter:'nearest',labelPrefix:'SM505TopHD'}),overlay:new A.Transparent.WebGPUTransparentFX({device:d,width:w,height:h,format:this.manager.format,labelPrefix:'SM505Overlay'})};for(const x of Object.values(this.fx)){try{await x.initialize();this._assertOpen()}catch(error){try{x.close?.()}catch(_e){}throw error}}
      this.world=d.createTexture({label:'SM505:world',size:{width:w,height:h},format:WORLD_FORMAT,usage:usage('GPUTextureUsage','RENDER_ATTACHMENT','TEXTURE_BINDING','COPY_SRC')});this.resources.push(this.world);
      this._buildCompositePipelines();await this._buildBackgroundReceiverPipeline();this._assertOpen();this._buildFoliageRaster();this._uploadLegacyAtlas();this._uploadBackdrop(true);
    }
    _buildCompositePipelines(){
      const d=this.device,m=d.createShaderModule({label:'SM505:composite',code:COMPOSITE_WGSL});this.sampler=d.createSampler({magFilter:'linear',minFilter:'linear'});
      this.basePipeline=d.createRenderPipeline({label:'SM505:opaque-resolve',layout:'auto',vertex:{module:m,entryPoint:'vs'},fragment:{module:m,entryPoint:'opaque',targets:[{format:WORLD_FORMAT}]},primitive:{topology:'triangle-list'}});
      this.overlayPipeline=d.createRenderPipeline({label:'SM505:overlay',layout:'auto',vertex:{module:m,entryPoint:'vs'},fragment:{module:m,entryPoint:'overlay',targets:[{format:WORLD_FORMAT,blend:{color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha',operation:'add'},alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha',operation:'add'}}}]},primitive:{topology:'triangle-list'}});
    }
    async _buildBackgroundReceiverPipeline(){
      const d=this.device,module=d.createShaderModule({label:'SM505:background-receiver',code:BACKGROUND_RECEIVER_WGSL});
      this.receiverCompilation=[];if(typeof module.getCompilationInfo==='function'){const info=await module.getCompilationInfo();this._assertOpen();this.receiverCompilation=Array.from(info.messages||[]).map(m=>({type:m.type,message:m.message,lineNum:m.lineNum,linePos:m.linePos}));const errors=this.receiverCompilation.filter(m=>m.type==='error');if(errors.length)throw new Error(`SM-505 background receiver WGSL: ${errors.map(m=>m.message).join('; ')}`);}
      this.receiverPipeline=d.createRenderPipeline({label:'SM505:background-receiver',layout:'auto',vertex:{module,entryPoint:'vs'},fragment:{module,entryPoint:'fs',targets:[{format:this.gb.formats.g0},{format:this.gb.formats.g1},{format:this.gb.formats.g2}]},primitive:{topology:'triangle-list'}});
      this.receiverSampler=d.createSampler({label:'SM505:background-nearest',magFilter:'nearest',minFilter:'nearest',addressModeU:'clamp-to-edge',addressModeV:'clamp-to-edge'});this.receiverBindings=null;
    }
    _renderBackgroundReceivers(){
      this._assertOpen();const object=this.gb._record('object').handle;
      if(!this.receiverBindings||this.receiverBindings.background!==this.backdrop||this.receiverBindings.object!==object){
        const group=this.device.createBindGroup({label:'SM505:background-receiver',layout:this.receiverPipeline.getBindGroupLayout(0),entries:[{binding:0,resource:this.receiverSampler},{binding:1,resource:this.backdrop.createView()},{binding:2,resource:object.createView()}]});
        this.receiverBindings={group,background:this.backdrop,object};
      }
      const views=this.gb._views(),encoder=this.device.createCommandEncoder({label:'SM505:background-receiver'});
      const pass=encoder.beginRenderPass({label:'SM505:background-receiver',colorAttachments:[views.g0,views.g1,views.g2].map(view=>({view,loadOp:'load',storeOp:'store'}))});
      pass.setPipeline(this.receiverPipeline);pass.setBindGroup(0,this.receiverBindings.group);pass.draw(3);pass.end();this.queue.submit([encoder.finish()]);this.receiverRenders=(this.receiverRenders||0)+1;
    }
    _buildFoliageRaster(){
      const d=this.device,m=d.createShaderModule({label:'SM505:foliage-raster',code:FOLIAGE_RASTER_WGSL}),target={format:WORLD_FORMAT,blend:{color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha',operation:'add'},alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha',operation:'add'}}};
      this.foliageRaster=d.createBuffer({label:'SM505:foliage-raster-data',size:this.api.Foliage.MAX_INSTANCES*48,usage:usage('GPUBufferUsage','STORAGE','COPY_DST')});this.foliageParams=[0,1,2].map(mode=>{const b=d.createBuffer({label:`SM505:foliage-raster-params:${mode}`,size:16,usage:usage('GPUBufferUsage','UNIFORM','COPY_DST')});this.queue.writeBuffer(b,0,new Float32Array([this.width,this.height,mode,1]));return b});this.foliageSampler=d.createSampler({magFilter:'nearest',minFilter:'nearest'});
      const desc=depth=>({label:`SM505:foliage:${depth?'depth':'front'}`,layout:'auto',vertex:{module:m,entryPoint:'vs'},fragment:{module:m,entryPoint:'fs',targets:[target]},primitive:{topology:'triangle-list'},depthStencil:depth?{format:'depth32float',depthWriteEnabled:false,depthCompare:'less-equal'}:undefined});
      this.foliageDepthPipeline=d.createRenderPipeline(desc(true));this.foliageFrontPipeline=d.createRenderPipeline(desc(false));this.resources.push(this.foliageRaster,...this.foliageParams);this.foliageWorldScale=null;
    }
    _uploadLegacyAtlas(){
      const src=this.game.atlas?.canvas;if(!src)throw new Error('SM-505 legacy atlas unavailable');this.legacyMeta=atlasMetaFromLegacy(this.game.atlas);this.legacyTexture=this.device.createTexture({label:'SM505:legacy-atlas',size:{width:src.width,height:src.height},format:'rgba8unorm-srgb',usage:usage('GPUTextureUsage','TEXTURE_BINDING','COPY_DST','RENDER_ATTACHMENT')});this.resources.push(this.legacyTexture);this.queue.copyExternalImageToTexture({source:src},{texture:this.legacyTexture,colorSpace:'srgb'},{width:src.width,height:src.height});
    }
    _capturePresentationInputs(scene){
      const sources=this.game.renderer.webgpuPresentationSources||{},roomId=String(scene.frame?.roomId||'unknown-room');
      if(sources.waterSignature&&!String(sources.waterSignature).startsWith(roomId+'|'))throw new Error('SM-505 presentation source belongs to a different room');
      // Cache captured bytes separately from GPU-resident revisions. A pending
      // scene can outlive its original canvases before _render even starts.
      // Only the current frame and latest pending frame retain older snapshots.
      const cache=this.presentationInputCache,backgroundRevision=sources.backgroundRevision??0,waterRevision=sources.waterRevision??0;
      const captured={roomId,background:cache?.roomId===roomId?cache.background:null,water:cache?.roomId===roomId?cache.water:null};
      if(!captured.background||captured.background.revision!==backgroundRevision){
        const canvas=sources.background,width=canvas?.width||1,height=canvas?.height||1;
        const image=canvas?.getContext?.('2d')?.getImageData?.(0,0,width,height);
        if(canvas&&(!image?.data||image.data.length!==width*height*4))throw new Error('SM-505 backdrop snapshot is incomplete');
        captured.background=Object.freeze({width,height,revision:backgroundRevision,pixels:image?new Uint8Array(image.data):new Uint8Array([0,0,0,255])});
      }
      if(!captured.water||captured.water.revision!==waterRevision){
        const canvas=sources.waterMask;
        if(canvas){const width=canvas.width,height=canvas.height,image=canvas.getContext?.('2d')?.getImageData?.(0,0,width,height);
          captured.water=Object.freeze({width,height,revision:waterRevision,coverage:waterCoverageFromRGBA(image?.data,width,height)});}
        else captured.water=null;
      }
      this.presentationInputCache=Object.freeze(captured);return this.presentationInputCache;
    }
    _uploadBackdrop(force=false,captured=null){
      if(captured){
        const value=captured.background;if(!value||(!force&&value.revision===this.lastSourceRevision.background))return;
        try{this.backdrop?.destroy?.()}catch(_e){}
        this.backdrop=this.device.createTexture({label:'SM505:backdrop',size:{width:value.width,height:value.height},format:'rgba8unorm-srgb',usage:usage('GPUTextureUsage','TEXTURE_BINDING','COPY_DST','RENDER_ATTACHMENT')});
        this.queue.writeTexture({texture:this.backdrop},value.pixels,{bytesPerRow:value.width*4,rowsPerImage:value.height},{width:value.width,height:value.height});this.lastSourceRevision.background=value.revision;return;
      }
      const source=this.game.renderer.webgpuPresentationSources?.background,revision=this.game.renderer.webgpuPresentationSources?.backgroundRevision??0;if(!force&&revision===this.lastSourceRevision.background)return;
      try{this.backdrop?.destroy?.()}catch(_e){};const sw=source?.width||1,sh=source?.height||1;this.backdrop=this.device.createTexture({label:'SM505:backdrop',size:{width:sw,height:sh},format:'rgba8unorm-srgb',usage:usage('GPUTextureUsage','TEXTURE_BINDING','COPY_DST','RENDER_ATTACHMENT')});if(source)this.queue.copyExternalImageToTexture({source},{texture:this.backdrop,colorSpace:'srgb'},{width:sw,height:sh});else this.queue.writeTexture({texture:this.backdrop},new Uint8Array([0,0,0,255]),{bytesPerRow:4},{width:1,height:1});this.lastSourceRevision.background=revision;
    }
    _updateWaterField(roomId,captured=null){
      if(captured){const value=captured.water;if(!value)return;if(captured.roomId!==roomId)throw new Error('SM-505 water snapshot room changed');if(value.revision===this.lastSourceRevision.water)return;this.water.setMask(value.coverage,value.width,value.height,{roomId,revision:String(value.revision)});this.lastSourceRevision.water=value.revision;return;}
      const s=this.game.renderer.webgpuPresentationSources||{},mask=s.waterMask,revision=s.waterRevision??0;if(!mask||revision===this.lastSourceRevision.water)return;
      const ctx=mask.getContext?.('2d'),img=ctx?.getImageData?.(0,0,mask.width,mask.height);if(img)this.water.setMask(waterCoverageFromRGBA(img.data,mask.width,mask.height),mask.width,mask.height,{roomId,revision:String(revision)});this.lastSourceRevision.water=revision;
    }
    _opaqueComposite(resolvedView=null){
      const enc=this.device.createCommandEncoder({label:'SM505:opaque-resolve'}),target=this.world.createView(),bind=this.device.createBindGroup({layout:this.basePipeline.getBindGroupLayout(0),entries:[{binding:0,resource:this.sampler},{binding:1,resource:this.backdrop.createView()},{binding:2,resource:resolvedView||this.lighting.outputTexture().createView()}]}),pass=enc.beginRenderPass({colorAttachments:[{view:target,clearValue:{r:0,g:0,b:0,a:1},loadOp:'clear',storeOp:'store'}]});pass.setPipeline(this.basePipeline);pass.setBindGroup(0,bind);pass.draw(3);pass.end();this.effects?.encodeAtmosphere?.(enc,target);this.queue.submit([enc.finish()]);
    }
    _blendTexture(encoder,source,target){
      const bind=this.device.createBindGroup({layout:this.overlayPipeline.getBindGroupLayout(0),entries:[{binding:0,resource:this.sampler},{binding:1,resource:source},{binding:2,resource:source}]}),pass=encoder.beginRenderPass({colorAttachments:[{view:target,loadOp:'load',storeOp:'store'}]});pass.setPipeline(this.overlayPipeline);pass.setBindGroup(0,bind);pass.draw(3);pass.end();
    }
    _packFoliageRaster(instances,settings={}){
      const cfg=this.api.Foliage.renderSettings(settings),a=new Float32Array(Math.max(12,instances.length*12));
      for(let i=0;i<instances.length;i++){
        const p=instances[i],o=i*12,uv=p.uv||[0,0,1,1];a.set([p.x,p.rootY,p.w,p.h],o);a.set(uv,o+4);
        a.set([finite(p.rootCutoff,.35),finite(p.bendExponent,1.6),cfg.foliageQuality,p.flip?1:0],o+8);
      }
      return a;
    }
    _renderFoliageStage(encoder,mode,count,depthView){
      if(!count)return;const params=this.foliageParams[mode],pipe=mode===2?this.foliageFrontPipeline:this.foliageDepthPipeline,bind=this.device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:this.foliageRaster}},{binding:1,resource:{buffer:this.foliage.outputBuffer}},{binding:2,resource:this.gb.atlas.albedo.createView()},{binding:3,resource:this.foliageSampler},{binding:4,resource:{buffer:params}}]}),desc={colorAttachments:[{view:this.world.createView(),loadOp:'load',storeOp:'store'}]};if(mode!==2)desc.depthStencilAttachment={view:depthView,depthLoadOp:'load',depthStoreOp:'store'};const pass=encoder.beginRenderPass(desc);pass.setPipeline(pipe);pass.setBindGroup(0,bind);pass.draw(30,count);pass.end();
    }
    _sourceFrames(scene,opaqueIds=new Set()){
      // Ownership and forward sprites are exclusive. Use actual canonical G-buffer
      // instances, rather than duplicating its atlas/category/alpha policy here.
      const forward=s=>!opaqueIds.has(String(s.id));
      const T=this.api.Transparent,legacyScene=frameScene(scene,s=>s.atlas==='legacy'&&forward(s)),hdScene=frameScene(scene,s=>s.atlas!=='legacy'&&forward(s)),overlayScene=frameScene(scene,()=>false,{procedural:true,overlays:true});
      return{legacy:T.buildCompatibilityFrame(legacyScene,this.legacyMeta),hd:T.buildCompatibilityFrame(hdScene,this.game.art.manifest),overlay:T.buildCompatibilityFrame(overlayScene,this.game.art.manifest)};
    }
    _invalidateForRoom(roomId){
      if(this.lastRoomId==null){this.lastRoomId=roomId;return}if(roomId===this.lastRoomId)return;for(const r of [this.effects,this.water,this.bloom,this.bloomTemporal,this.dsoHierarchy,this.visibility])try{r?.invalidate?.('room-change')}catch(_e){}this.lastRoomId=roomId;this.lastSourceRevision.water=null;
    }
    async _renderOpaqueLighting(scene,settings,macroLightId){
      const plan=visibilityLightPlan(scene,settings,this.api.Lighting,this.api.Shadows,macroLightId);
      const source=()=>this.visibility.sourceFromPaths(this.gb,this.shadows,this.dsoHierarchy,this.bloomTemporal,this.effects?.ambientProducer()||null);
      const visibilityOptions=(batch=null)=>({gtao:!!this.effects?.ambientProducer(),wait:false,
        dso:batch?batch.macro:settings.lighting!==false&&settings.shadows!==false,
        darkBloom:batch?batch.macro:settings.lighting!==false&&settings.shadows!==false,
        selfShadow:batch?batch.selfShadow:settings.selfShadowing!==false&&settings.lighting!==false,
        contactShadow:batch?batch.contactShadow:settings.contactShadows!==false&&settings.lighting!==false,
        materialAOStrength:clamp(finite(settings.materialAOStrength,.62),0,1)});
      let first=true;
      for(const batch of plan.batches){
        this._assertOpen();const subset=lightSubset(scene,batch.ids);
        const subsetIds=this.api.Lighting.buildCanonicalLights(subset,settings).map(l=>l.id);
        if(JSON.stringify(subsetIds)!==JSON.stringify(batch.ids))throw new Error('SM-505 per-light subset lost canonical light identity');
        await this.shadows.render(this.gb,subset,{...settings,selfShadowing:batch.selfShadow,contactShadows:batch.contactShadow},{reconstructSelf:batch.selfShadow&&settings.selfShadowReconstruction!==false,wait:false});this._assertOpen();
        await this.visibility.update(source(),visibilityOptions(batch));this._assertOpen();
        await this.lighting.accumulateDirect(this.gb,subset,settings,{visibilityView:this.visibility.bindings().visibility,clear:first,wait:false});this._assertOpen();first=false;
      }
      // Existing forward consumers retain their accepted aggregate visibility.
      // No DSO/Bloom/temporal producer is advanced a second time here.
      await this.shadows.render(this.gb,scene,settings,{reconstructSelf:false,wait:false});this._assertOpen();
      await this.visibility.update(source(),visibilityOptions());this._assertOpen();
      await this.lighting.resolveDirect(this.gb,scene,settings,{ambientVisibilityView:this.visibility.bindings().visibility,wait:false});this._assertOpen();
      this.lastOpaqueVisibilityPlan=plan;
    }
    async _render(scene,retainedInputs=null){
      this._assertOpen();this.api.Scene.validateRenderScene(scene);const foliageFrame=this._foliageFrame(scene),waterFrame=capturedWaterFrame(scene),e=this._extent(),resize=e.width!==this.width||e.height!==this.height,presentationInputs=retainedInputs||this._capturePresentationInputs(scene);if(resize){await this._rebuild(e.width,e.height);this._assertOpen()}
      this._uploadBackdrop(false,presentationInputs);const scaled=scaleScene(scene,this.width,this.height,this.api.Pseudo,this.api.Lighting),s=scaled.scene,quality=this.root?.steelMothWebGPUQualityRuntime?.preset||this.game.graphics?.webgpuQualityPreset||'Medium',Q=this.api.Quality;
      this.nativeUnits={scale:scaled.scale,worldScale:s.settings.worldScale,materialHeightScaleY:s.settings.materialHeightScaleY,depth:'canonical authored units; native raster Y converted before shared kernel',material:'logical compatibility factor before clamp; native height decoded once'};this._invalidateForRoom(String(s.frame?.roomId||'unknown-room'));const effectOptions=this.effects.beginFrame(s,this.root?.steelMothWebGPUEffectsRuntime?.settings?.()||{}, {deviceGeneration:this.manager._generation||1,backendGeneration:this.root?.steelMothBackendRuntime?._generation||1,quality});const shadowSettings=this.api.Effects.shadowSettings({...Q.localShadowSettings(quality,s.settings||{}),selfShadowing:s.settings?.lighting!==false&&s.settings?.selfShadowing!==false,contactShadows:s.settings?.lighting!==false&&s.settings?.contactShadows!==false},effectOptions);
      const baseAtlas=this.game.art.manifest,heightScale=s.settings.materialHeightScaleY;
      if(!this.nativeAtlas||this.nativeAtlas.source!==baseAtlas||this.nativeAtlas.scaleY!==heightScale)this.nativeAtlas={source:baseAtlas,scaleY:heightScale,atlas:nativeOwnershipAtlas(baseAtlas,heightScale)};
      const opaqueInstances=this.api.Ownership.buildOwnershipSceneInstances(s,this.nativeAtlas.atlas);
      await this.gb.renderInstances(opaqueInstances,{worldScale:s.settings.worldScale,wait:false});this._assertOpen();this._renderBackgroundReceivers();const opaqueIds=new Set(opaqueInstances.map(instance=>String(instance.id)));await this.depth.buildFromOwnership(this.gb,{wait:false});this._assertOpen();await this.effects.updateAmbient(this.gb,this.depth);this._assertOpen();await this.occ.update(s,{wait:false});this._assertOpen();await this.clusters.update(this.occ,{...nativeClusterOptions(s.settings.worldScale,this.api.Clusters),wait:false});this._assertOpen();await this.dominance.update(this.clusters,this.occ,this.api.Lighting.buildCanonicalLights(s,shadowSettings),{relevancePadding:finite(this.api.Dominance?.DEFAULTS?.relevancePadding,4)*s.settings.worldScale,wait:false});this._assertOpen();
      const macroDriver=macroLightDriver(s,shadowSettings,this.api.Lighting,this.api.Shadows,this.dominance.snapshot),lightId=macroDriver?.id||null;await this.dso.update(this.clusters,this.occ,this.dominance,{lightId,worldScale:s.settings.worldScale,wait:false});this._assertOpen();await this.dsoHierarchy.update(this.dso,{quality,wait:false});this._assertOpen();await this.bloom.update(this.bloom.sourceFromPaths(this.dsoHierarchy,this.depth),{quality,wait:false});this._assertOpen();await this.bloomTemporal.update(this.bloomTemporal.sourceFromPaths(this.bloom,this.depth,this.gb,this.dsoHierarchy,macroDriver||{}),{wait:false});this._assertOpen();await this._renderOpaqueLighting(s,shadowSettings,lightId);this._assertOpen();const resolvedView=await this.effects.resolveColour(this.lighting,this.gb,this.depth,this.visibility);this._assertOpen();if(effectOptions.atmosphere&&effectOptions.atmosphere!=='Off'){await this.effects.updateAtmosphere(s,this.depth,this.gb,this.dso);this._assertOpen();}
      if(this.foliageParams&&this.foliageWorldScale!==s.settings.worldScale){this.foliageParams.forEach((buffer,mode)=>this.queue.writeBuffer(buffer,0,new Float32Array([this.width,this.height,mode,s.settings.worldScale])));this.foliageWorldScale=s.settings.worldScale}
      this._opaqueComposite(resolvedView);this._updateWaterField(String(s.frame.roomId||'unknown-room'),presentationInputs);
      const frames=this._sourceFrames(s,opaqueIds),depthView=this.gb._views().depth,enc=this.device.createCommandEncoder({label:'SM505:forward-compose'}),worldView=this.world.createView();
      const forward=(effectOptions.waterLighting||effectOptions.foliageLighting)?this.effects.forwardSource(this.lighting,this.gb,this.depth,this.visibility,worldView):null;
      const waterDesc=(s.proceduralLayers||[]).find(p=>p.kind==='water')?.descriptor;if(waterDesc&&this.water.fieldTexture){const source=effectOptions.waterLighting?forward:this.water.sourceFromPaths(this.lighting,this.gb,this.visibility);source.sceneView=worldView;await this.water.render(source,s,{...(s.settings||{}),...waterDesc,worldScale:s.settings.worldScale,advancedLighting:effectOptions.waterLighting,surface:{worldZ:0,category:'ground'}},{wait:false,time:waterFrame.timeSeconds,ripples:waterFrame.ripples});this._assertOpen();this._blendTexture(enc,this.water.outputTexture().createView(),worldView)}
      if(foliageFrame){const instances=scaleFoliageInstances(foliageFrame.instances,scaled.scale);const foliageSettings={...(s.settings||{}),foliageQuality:foliageFrame.quality};this.foliage.upload(instances,{sources:foliageFrame.sources||[],settings:foliageSettings});this.queue.writeBuffer(this.foliageRaster,0,this._packFoliageRaster(instances,foliageSettings));this.foliage.encode(enc,effectOptions.foliageLighting?forward:this.foliage.sourceFromPaths(this.lighting,this.gb,this.visibility),{...(s.settings||{}),foliageQuality:foliageFrame.quality,advancedLighting:effectOptions.foliageLighting},foliageFrame.timeSeconds,'final');this._renderFoliageStage(enc,0,instances.length,depthView);this._renderFoliageStage(enc,1,instances.length,depthView)}
      this.fx.worldLegacy.uploadFrame(frames.legacy);this.fx.worldHd.uploadFrame(frames.hd);for(const stage of ['world-alpha','world-additive']){this.fx.worldLegacy.renderStage(stage,{encoder:enc,targetView:worldView,frame:frames.legacy,atlasView:this.legacyTexture.createView(),depthView});this.fx.worldHd.renderStage(stage,{encoder:enc,targetView:worldView,frame:frames.hd,atlasView:this.gb.atlas.albedo.createView(),depthView})}
      if(foliageFrame)this._renderFoliageStage(enc,2,this.foliage.count,depthView);
      const output=this.context.getCurrentTexture().createView(),postSettings=this.api.NightGrade.apply(s.settings||{},effectOptions.presentationGrade);this.presentationGrade=this.api.NightGrade.diagnostics(s.settings||{},effectOptions.presentationGrade);this.post.render({encoder:enc,sceneView:worldView,outputView:output,settings:postSettings,grade:s.post?.grade||[1,1,1],raw:false});
      this.fx.overlay.uploadFrame(frames.overlay);this.fx.overlay.renderStage('post-effects',{encoder:enc,targetView:output,frame:frames.overlay});
      this.fx.topLegacy.uploadFrame(frames.legacy);this.fx.topHd.uploadFrame(frames.hd);for(const stage of ['top-additive','top-alpha']){this.fx.topLegacy.renderStage(stage,{encoder:enc,targetView:output,frame:frames.legacy,atlasView:this.legacyTexture.createView()});this.fx.topHd.renderStage(stage,{encoder:enc,targetView:output,frame:frames.hd,atlasView:this.gb.atlas.albedo.createView()})}
      for(const stage of ['objective','guide'])this.fx.overlay.renderStage(stage,{encoder:enc,targetView:output,frame:frames.overlay});
      this.lastPlan=this.api.Ordering.buildFramePlan({water:!!waterDesc,foliage:{instances:foliageFrame?.instances||[]},transparentFrame:frames.overlay});this.queue.submit([enc.finish()]);await this._completeFrame();this.lastFoliageFrame=foliageFrame;
    }
    _foliageFrame(scene){
      // Ordinary scenes carry the already-updated gameplay authority. Presence,
      // geometry, foreground blend and wind time all come from that one snapshot.
      if(Object.prototype.hasOwnProperty.call(scene.frame||{},'foliage')){
        this.syntheticFoliageKey=null;this.syntheticFoliageTimeMs=null;
        return capturedFoliageFrame(scene,this.api.Foliage.MAX_INSTANCES||208);
      }
      // Explicit synthetic fixtures may supply a descriptor and bounded actors.
      // They have no live Game dependency and advance only with the scene clock.
      const input=clone(scene.frame?.syntheticFoliage||null);if(!input?.descriptor){this.syntheticFoliageKey=null;this.syntheticFoliageTimeMs=null;return null;}
      const roomId=String(scene.frame.roomId),clock=scene.frame.timeMs,settings=clone(scene.settings||{});
      if(!Number.isFinite(clock)||!Array.isArray(input.actors||[])||(input.actors||[]).length>8)
        throw new Error('SM-505 synthetic foliage requires a finite logical clock and bounded actors');
      const quality=clamp(Math.round(finite(settings.foliageQuality,3)),0,3),key=roomId+'|'+String(input.descriptor.signature||'')+'|q:'+quality;
      const reset=this.syntheticFoliageKey!==key||!Number.isFinite(this.syntheticFoliageTimeMs)||clock<this.syntheticFoliageTimeMs;
      if(reset)this.foliageAuthority=new this.api.Foliage.FoliageFrameAuthority(this.game.art.manifest);
      this.foliageAuthority.setDescriptor(input.descriptor,settings);
      const dt=reset?0:Math.min(.1,Math.max(0,(clock-this.syntheticFoliageTimeMs)/1000));
      const time=settings.foliageFreezeWind?this.foliageAuthority.time:clock/1000;
      const frame=this.foliageAuthority.update(dt,input.actors||[],settings,time);
      this.syntheticFoliageKey=key;this.syntheticFoliageTimeMs=clock;
      return{schema:'steelmoth-synthetic-foliage-frame/v1',source:'synthetic-logical-clock',roomId,
        descriptorSignature:String(input.descriptor.signature||''),descriptorKey:key,quality,
        timeSeconds:frame.time,instances:clone(frame.instances),sources:clone(frame.sources)};
    }
    async _rebuild(width,height){
      this._assertOpen();
      try{
        this._closeResources();this.width=width;this.height=height;this.canvas.width=width;this.canvas.height=height;this.resources=[];this.lastSourceRevision={background:null,water:null};await this._buildValidatedResources();this._assertOpen();
      }catch(error){this.ready=false;this._closeResources();throw error}
    }
    consume(scene){
      if(!this.ready||this.closed)return false;const frame={scene,presentationInputs:this._capturePresentationInputs(scene)};if(this.rendering){this.pending=frame;this.droppedFrames++;return true}this.rendering=true;this._drain(frame);return true;
    }
    async _drain(frame){
      try{while(frame&&!this.closed){this.pending=null;await this._render(frame.scene,frame.presentationInputs);frame=this.pending}}
      catch(error){if(this.closed){this._closeResources();return}this.lastError=String(error?.stack||error);this.ready=false;try{this.onFailure(error,this)}catch(_e){}}
      finally{this.rendering=false;if(this.closed||!this.ready){this.pending=null;this.presentationInputCache=null}}
    }
    diagnostics(){return{schema:SCHEMA,ready:this.ready,closed:this.closed,extent:{width:this.width,height:this.height},presentedFrames:this.presentedFrames,submittedFrames:this.submittedFrames,completedFrames:this.completedFrames,waitingForGPU:this.waitingForGPU,lastHostCompletionWaitMs:this.lastHostCompletionWaitMs??null,frameCountMeaning:'GPU-completed presentation commands; compositor/display delivery requires a capture',backpressure:'one GPU frame plus at most one latest pending scene; gameplay continues independently',droppedFrames:this.droppedFrames,pending:!!this.pending,lastRoomId:this.lastRoomId,lastError:this.lastError,ordering:this.lastPlan?this.api.Ordering.diagnostics(this.lastPlan):null,quality:this.root?.steelMothWebGPUQualityRuntime?.preset||'Medium',gtaoEnabled:!!this.effects?.ambientProducer(),effects:this.effects?.diagnostics?.()||null,presentationGrade:clone(this.presentationGrade||null),nativeUnits:clone(this.nativeUnits||null),foliageFrame:this.lastFoliageFrame?{source:this.lastFoliageFrame.source,roomId:this.lastFoliageFrame.roomId,descriptorKey:this.lastFoliageFrame.descriptorKey,quality:this.lastFoliageFrame.quality,timeSeconds:this.lastFoliageFrame.timeSeconds,instanceCount:this.lastFoliageFrame.instances.length,foregroundCount:this.lastFoliageFrame.instances.filter(p=>p.flags>.015).length}:null,opaqueVisibility:{policy:'light-identified streamed direct; one compression; ambient AO once; emissive unmasked',plan:clone(this.lastOpaqueVisibilityPlan||null)},backgroundReceiver:{policy:'unowned material receiver; object ID and depth unchanged',renderCount:this.receiverRenders||0,compilation:clone(this.receiverCompilation||[])},presentationCanvas:this.canvas?.id||null,sourceOwnership:'backend-neutral RenderScene + renderer-derived presentation resources',resourceDeltaPolicy:'SM-505 adds rgba16float world and raw-direct accumulation targets, backdrop/legacy atlas copies and bounded foliage raster buffers; M1-M5 producer resources are reused.'}}
    _closeResources(){
      for(const x of Object.values(this.fx||{}))try{x.close?.()}catch(_e){};for(const x of [this.effects,this.post,this.water,this.foliage,this.visibility,this.bloomTemporal,this.bloom,this.dsoHierarchy,this.dso,this.dominance,this.clusters,this.occ,this.depth,this.shadows,this.lighting,this.gb])try{x?.close?.()}catch(_e){};for(const x of this.resources||[])try{x?.destroy?.()}catch(_e){};try{this.backdrop?.destroy?.()}catch(_e){};this.effects=null;this.fx=null;this.receiverBindings=null;this.nativeAtlas=null;this.lastFoliageFrame=null;this.syntheticFoliageKey=null;this.syntheticFoliageTimeMs=null;this.resources=[];
    }
    close(){if(this.closed)return;this.closed=true;this.ready=false;this.pending=null;this.presentationInputCache=null;this._closeResources();try{this.context?.unconfigure?.()}catch(_e){};try{this.canvas?.remove?.()}catch(_e){};this.canvas=null;this.context=null}
  }

  function create(options){return new WebGPUScenePresenter(options)}
  return{SCHEMA,WORLD_FORMAT,COMPOSITE_WGSL,BACKGROUND_RECEIVER_WGSL,FOLIAGE_RASTER_WGSL,waterCoverageFromRGBA,scaleScene,scaleFoliageInstances,capturedWaterFrame,capturedFoliageFrame,atlasMetaFromLegacy,nativeOwnershipAtlas,nativeClusterOptions,frameScene,visibilityLightPlan,lightSubset,macroLightDriver,WebGPUScenePresenter,create};
});

