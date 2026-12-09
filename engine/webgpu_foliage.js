'use strict';

(function(root,factory){
  let Foliage=root?.RelayFoliageFX||null;
  let Lighting=root?.SteelMothWebGPULighting||null;
  let Forward=root?.SteelMothWebGPUForwardLighting||null;
  if(typeof module==='object'&&module.exports){
    if(!Foliage){try{Foliage=require('./foliagefx.js');}catch(_e){Foliage=null;}}
    if(!Lighting){try{Lighting=require('./webgpu_lighting.js');}catch(_e){Lighting=null;}}
    if(!Forward)Forward=require('./webgpu_forward_lighting.js');
  }
  const api=factory(Foliage,Lighting,Forward,root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.SteelMothWebGPUFoliage=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(Foliage,Lighting,Forward,root){
  if(!Foliage)throw new Error('RelayFoliageFX is required before webgpu_foliage');
  if(!Lighting)throw new Error('SteelMothWebGPULighting is required before webgpu_foliage');

  const SCHEMA='steelmoth-webgpu-foliage/v1';
  const SNAPSHOT_SCHEMA='steelmoth-webgpu-foliage-snapshot/v1';
  const MAX_INSTANCES=Foliage.FOLIAGE_HARD_CAP||208;
  const INSTANCE_STRIDE=80;
  const OUTPUT_STRIDE=48;
  const PARAM_BYTES=64;
  const CLASS_FLAGS=Object.freeze({receiver:1,contact:2,macro:4,tiny:8});
  const DEBUG_MODES=Object.freeze(['final','lighting','direct-visibility','ambient-visibility','depth','front-blend','classification','bend','indirect','forward-support','surface-visibility']);
  const PALETTE=Object.freeze({
    GROUND_MOSS:Object.freeze([.055,.19,.17]),
    SHORT_GRASS:Object.freeze([.065,.255,.225]),
    FERN:Object.freeze([.09,.31,.255]),
    BROAD_LEAF:Object.freeze([.105,.34,.275]),
    FLOWER_CLUSTER:Object.freeze([.12,.32,.255]),
    BUSH:Object.freeze([.075,.285,.235])
  });
  const DEFAULTS=Object.freeze({foliageQuality:3,foliageWindStrength:.78,foliageWindSpeed:.82,foliageInteractionStrength:1,foliageShadingStrength:.9,foliageBendAmount:1,ambient:.3,lighting:true,advancedLighting:false,indirectWeight:1,worldScale:1});
  const FALLBACK_BUFFER_USAGE=Object.freeze({MAP_READ:0x0001,COPY_SRC:0x0004,COPY_DST:0x0008,UNIFORM:0x0040,STORAGE:0x0080});
  const MAP_MODE_READ=0x0001;
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const finite=(v,f=0)=>Number.isFinite(Number(v))?Number(v):f;
  const clone=v=>v==null?v:JSON.parse(JSON.stringify(v));
  const usage=(...names)=>names.reduce((v,n)=>v|Number(root?.GPUBufferUsage?.[n]??FALLBACK_BUFFER_USAGE[n]??0),0);
  const colorFor=i=>(PALETTE[i?.category]||PALETTE.BROAD_LEAF).slice();

  // The staged producer uses a uniform category palette as its diffuse material.
  // An ordinary atlas consumer already has the authored albedo: recover only
  // the illumination/incident response, then apply that albedo exactly once.
  function texturedColorReference(instance,shadedColor,linearAlbedo){
    const palette=colorFor(instance);
    return palette.map((p,i)=>Math.max(0,finite(linearAlbedo?.[i]))*Math.max(0,finite(shadedColor?.[i]))/p);
  }
  function materialPaletteWGSL(){
    const names=Foliage.CATEGORY_NAMES||Object.keys(PALETTE);
    return 'fn smFoliageMaterialPalette(category:u32)->vec3f {switch category {'+names.map((name,i)=>'case '+i+'u:{return vec3f('+colorFor({category:name}).map(v=>String(v)).join(',')+');}').join('')+'default:{return vec3f('+PALETTE.BROAD_LEAF.join(',')+');}}}';
  }

  function normalizeSettings(raw={}){
    const o={...DEFAULTS,...raw};
    return{foliageQuality:clamp(Math.round(finite(o.foliageQuality,3)),0,3),foliageWindStrength:clamp(finite(o.foliageWindStrength,.78),0,4),foliageWindSpeed:clamp(finite(o.foliageWindSpeed,.82),0,4.5),foliageInteractionStrength:clamp(finite(o.foliageInteractionStrength,1),0,4),foliageShadingStrength:clamp(finite(o.foliageShadingStrength,.9),0,2),foliageBendAmount:clamp(finite(o.foliageBendAmount,1),0,3),ambient:clamp(finite(o.ambient,.3),0,2),lighting:o.lighting!==false,advancedLighting:o.advancedLighting===true,indirectWeight:clamp(finite(o.indirectWeight,1),0,1),worldScale:Lighting.worldScale(o)};
  }
  function renderSettings(raw={}){
    const settings=normalizeSettings(raw);
    // Match the retained WebGL2 animation toggle without rebuilding geometry.
    // Descriptor quality remains authored; only render parameters become still.
    if(raw.foliageFX===false){settings.foliageQuality=0;settings.foliageWindStrength=0;settings.foliageInteractionStrength=0;settings.foliageBendAmount=0;}
    return settings;
  }
  function classificationFor(instance={}){
    const h=Math.max(0,finite(instance.authoredHeight,finite(instance.h,0)/Lighting.worldScale(instance))),category=String(instance.category||'BROAD_LEAF');
    if(category==='GROUND_MOSS'||category==='SHORT_GRASS'||h<5)return{role:'receiver-only',flags:CLASS_FLAGS.receiver|CLASS_FLAGS.tiny,macroEligible:false,contactEligible:false};
    if(category==='FERN'||category==='FLOWER_CLUSTER')return{role:'contact-receiver',flags:CLASS_FLAGS.receiver|CLASS_FLAGS.contact,macroEligible:false,contactEligible:true};
    const macro=(category==='BUSH'&&h>=8)||(category==='BROAD_LEAF'&&h>=10);
    return{role:macro?'macro-eligible':'contact-receiver',flags:CLASS_FLAGS.receiver|CLASS_FLAGS.contact|(macro?CLASS_FLAGS.macro:0),macroEligible:macro,contactEligible:true};
  }
  function canonicalLightVector(light,screenXY,z=0){const dx=finite(light?.position?.[0],0)-finite(screenXY?.[0],0),dy=-(finite(light?.position?.[1],0)-finite(screenXY?.[1],0)),dz=finite(light?.position?.[2],0)-finite(z,0),d=Math.hypot(dx,dy,dz)||1;return[dx/d,dy/d,dz/d];}
  function rootedWeight(verticalUV,instance,quality=3){return Foliage.RootedDeformation.weight(verticalUV,{root_cutoff:instance?.rootCutoff??.35,bend_exponent:instance?.bendExponent??1.6},quality);}
  // Evaluate the bounded original actor wake/recovery field in authored units.
  // This is cosmetic preparation from an immutable frame snapshot, not a second
  // simulation step. At most 208 instances × 8 sources × 2 recovery events.
  function aggregateInteraction(root,sources=[],strength=1,profile={}){
    let x=0,y=0;
    const smooth=(a,b,v)=>{const t=clamp((v-a)/Math.max(.0001,b-a),0,1);return t*t*(3-2*t);};
    const rate=clamp(finite(profile.stiffness,7)*(1-clamp(finite(profile.damping,.89),0,.999))*1.75,.45,5.5);
    for(const source of Array.from(sources||[]).slice(0,8)){
      const sx=finite(source.x),sy=finite(source.y),vx=finite(source.vx),vy=finite(source.vy),speed=Math.hypot(vx,vy);
      const dx=finite(root.x)-sx,dy=finite(root.y)-sy,dl=Math.max(.001,Math.hypot(dx,dy)),radius=Math.max(1,finite(source.radius,1)),str=clamp(finite(source.strength,1),0,4)*strength;
      const radial=1-smooth(0,radius,dl),wake=clamp(speed*.24,0,30),dirX=speed>.5?vx/speed:0,dirY=speed>.5?vy/speed:0;
      const tailX=sx-dirX*wake,tailY=sy-dirY*wake,segX=sx-tailX,segY=sy-tailY;
      const t=clamp(((root.x-tailX)*segX+(root.y-tailY)*segY)/Math.max(segX*segX+segY*segY,.001),0,1);
      const wi=1-smooth(0,radius*1.10,Math.hypot(root.x-(tailX+segX*t),root.y-(tailY+segY*t)));
      x+=(dx/dl*radial+dirX*.72*wi)*str;y+=(dy/dl*radial+dirY*.72*wi)*str;
      for(const event of [source.recoveryA,source.recoveryB]){
        if(!event||finite(event.strength)<=0)continue;
        const rx=root.x-finite(event.x),ry=root.y-finite(event.y),rl=Math.max(.001,Math.hypot(rx,ry));
        const amount=(1-smooth(0,radius*.92,rl))*Math.exp(-Math.max(0,finite(event.age))*rate)*finite(event.strength)*str*.62;
        x+=(rx/rl+dirX*.24)*amount;y+=(ry/rl+dirY*.24)*amount;
      }
    }
    return{x,y};
  }
  function interactionBend(instance,sources=[],settings={}){
    const cfg=renderSettings(settings),scale=Lighting.worldScale(instance),root={x:finite(instance.x)/scale,y:finite(instance.rootY)/scale};
    if(cfg.foliageQuality===0||cfg.foliageInteractionStrength===0)return 0;
    return aggregateInteraction(root,sources,cfg.foliageInteractionStrength*finite(instance.interactionScale,1),instance).x*2.6;
  }
  function referenceBend(instance,time,settings={},sources=[]){const s=renderSettings(settings),wind=new Foliage.WindField().sample(instance.x/s.worldScale,instance.rootY/s.worldScale,time,s,instance.variation),inter=aggregateInteraction({x:instance.x/s.worldScale,y:instance.rootY/s.worldScale},sources,s.foliageInteractionStrength*finite(instance.interactionScale,1),instance);return(wind.x*finite(instance.bendScale,1)*s.foliageBendAmount*2.1+inter.x*2.6)*rootedWeight(1,instance,s.foliageQuality)*s.worldScale;}
  function shadeFoliageReference(instance,lights=[],visibility={directVisibility:1,ambientVisibility:1},settings={},time=0,sources=[]){
    const s=renderSettings(settings),base=colorFor(instance),directVis=clamp(finite(visibility.directVisibility,1),0,1),ambientVis=clamp(finite(visibility.ambientVisibility,1),0,1),bend=referenceBend(instance,time,s,sources),nx=clamp(-bend*.055/s.worldScale,-.65,.65),nz=Math.sqrt(Math.max(.001,1-nx*nx));let direct=0;
    if(s.lighting)for(const light of lights||[]){const L=canonicalLightVector(light,[instance.x,instance.rootY],finite(instance.h,0)*.18),NoL=Math.max(0,nx*L[0]+nz*L[2]),dx=finite(light?.position?.[0],0)-instance.x,dy=finite(light?.position?.[1],0)-instance.rootY,d=Math.hypot(dx,dy),radius=Math.max(1,finite(light?.radius,1));if(d>radius)continue;let atten=Math.exp(-2.3*(d/radius)*(d/radius));if(light.type==='cone'){if(d<=.5)continue;const co=(-dx*finite(light.direction?.[0],1)-dy*finite(light.direction?.[1],0))/d,t=clamp((co-finite(light.outerCos,-1))/Math.max(.000001,finite(light.innerCos,1)-finite(light.outerCos,-1)),0,1);atten=t*t*(3-2*t)*Math.pow(Math.max(0,1-d/radius),.42);}const lum=finite(light?.color?.[0],1)*.2126+finite(light?.color?.[1],1)*.7152+finite(light?.color?.[2],1)*.0722;direct+=lum*finite(light?.intensity,0)*atten*(.26+.74*NoL);}
    const illum=s.lighting?clamp(s.ambient*ambientVis+direct*directVis*s.foliageShadingStrength,0,2):1;
    const eligible=classificationFor(instance).macroEligible;const surfaceVisible=visibility.opaqueDepth==null||finite(instance.flags,0)>=.5||Forward.surfaceVisible(Math.round(instance.rootY),visibility.opaqueDepth,{worldZ:clamp(finite(instance.h,0)*.18/s.worldScale,0,64),layer:instance.depthLayer??0,bias:instance.depthBias??0},s.worldScale);const gi=s.advancedLighting&&s.lighting&&eligible&&surfaceVisible?Forward.diffuseReference(visibility.incident,base,ambientVis,s,visibility.supportReason||0):[0,0,0];return{color:base.map((v,k)=>v*illum+gi[k]),indirect:gi,alpha:clamp(.82+finite(instance.tintStrength,.07)*.18,0,1),illumination:illum,directVisibility:directVis,ambientVisibility:ambientVis,bend,emissive:0};
  }
  function copyActorSources(actors=[]){return Array.from(actors||[]).map((a,i)=>({id:String(a?.id??`actor:${i}`),type:a?.type||'actor',x:finite(a?.x),y:finite(a?.y),vx:finite(a?.vx),vy:finite(a?.vy),radius:finite(a?.radius,34),strength:finite(a?.strength,1),halfW:finite(a?.halfW,9),halfH:finite(a?.halfH,10),priority:finite(a?.priority,a?.type==='player'?100:20)}));}
  function packInstances(instances=[],motion={}){const n=Math.min(MAX_INSTANCES,instances.length),buf=new ArrayBuffer(n*INSTANCE_STRIDE),f=new Float32Array(buf),u=new Uint32Array(buf);for(let i=0;i<n;i++){const p=instances[i],c=classificationFor(p),base=colorFor(p),o=i*20;f[o]=p.x;f[o+1]=p.rootY;f[o+2]=p.w;f[o+3]=p.h;f[o+4]=finite(p.bendScale,1);f[o+5]=finite(p.rootCutoff,.35);f[o+6]=finite(p.bendExponent,1.6);f[o+7]=finite(p.interactionScale,1);f[o+8]=finite(p.variation,.5);f[o+9]=finite(p.flags,0);f[o+10]=finite(p.depthBias,0);f[o+11]=finite(p.tintStrength,.07);f[o+12]=base[0];f[o+13]=base[1];f[o+14]=base[2];f[o+15]=.92;u[o+16]=c.flags>>>0;u[o+17]=(Foliage.CATEGORY_IDS?.[p.category]??3)>>>0;f[o+18]=interactionBend(p,motion.sources||[],motion.settings||{});f[o+19]=clamp(finite(p.depthLayer,0),-1,2);}return new Uint8Array(buf);}
  function packParams(width,height,time,settings={},count=0,lightCount=0,debugMode='final'){const s=renderSettings(settings),b=new ArrayBuffer(PARAM_BYTES),f=new Float32Array(b),u=new Uint32Array(b);u[0]=Math.max(1,Math.round(width));u[1]=Math.max(1,Math.round(height));u[2]=Math.min(MAX_INSTANCES,Math.max(0,count|0));u[3]=Math.min(Lighting.MAX_LIGHTS||17,Math.max(0,lightCount|0));f[4]=finite(time,0);f[5]=s.foliageWindStrength;f[6]=s.foliageWindSpeed;f[7]=s.foliageShadingStrength;f[8]=s.foliageBendAmount;f[9]=s.ambient;u[10]=DEBUG_MODES.indexOf(debugMode)>=0?DEBUG_MODES.indexOf(debugMode):0;u[11]=s.foliageQuality;u[12]=s.lighting?1:0;f[13]=s.worldScale;return new Uint8Array(b);}

  class FoliageFrameAuthority{
    constructor(manifest={}){this.registry=new Foliage.FoliageRegistry(manifest);this.interaction=new Foliage.InteractionField();this.depth=new Foliage.DepthClassifier();this.instances=[];this.descriptor=null;this.signature='';this.quality=-1;this.time=0;this.last={foregroundCount:0,backgroundCount:0,dirty:false};}
    setDescriptor(descriptor={},settings={}){const s=normalizeSettings(settings),key=`${descriptor?.signature||''}|q:${s.foliageQuality}`;this.descriptor=descriptor;if(key===this.signature)return false;this.instances=Foliage.generateFoliageInstances(descriptor,this.registry,s.foliageQuality);this.depth.setInstances(this.instances);this.signature=key;this.quality=s.foliageQuality;this.last={foregroundCount:0,backgroundCount:this.instances.length,dirty:false};return true;}
    update(dt,actors=[],settings={},time=null){const s=normalizeSettings(settings);if(s.foliageQuality!==this.quality&&this.descriptor)this.setDescriptor(this.descriptor,s);this.time=Number.isFinite(time)?Number(time):this.time+Math.max(0,finite(dt));const safeActors=copyActorSources(actors),sources=this.interaction.update(Math.max(0,finite(dt)),safeActors,s.foliageQuality);this.last=this.depth.update(Math.max(0,finite(dt)),sources);return{instances:this.instances,sources:this.interaction.bounded(),time:this.time,depth:{...this.last}};}
    snapshot(){const classes={receiverOnly:0,contact:0,macro:0};for(const p of this.instances){const c=classificationFor(p);if(c.role==='receiver-only')classes.receiverOnly++;if(c.contactEligible)classes.contact++;if(c.macroEligible)classes.macro++;}return{schema:SNAPSHOT_SCHEMA,signature:this.signature,instanceCount:this.instances.length,foregroundCount:this.last.foregroundCount||0,classes};}
  }

  const WGSL=`
struct Instance { rootSize:vec4f, profile:vec4f, aux:vec4f, base:vec4f, ids:vec4u };
struct Output { color:vec4f, state:vec4f, ids:vec4u };
struct Light { posRadius:vec4f,colorIntensity:vec4f,directionCone:vec4f,kindFlags:vec4f };
struct Params { sizeCount:vec4u, timeWind:vec4f, shadeAmbient:vec4f, debugQuality:vec4u };
@group(0) @binding(0) var<storage,read> instances:array<Instance>;
@group(0) @binding(1) var<storage,read> lights:array<Light>;
@group(0) @binding(2) var visibilityTex:texture_2d<f32>;
@group(0) @binding(3) var depthTex:texture_depth_2d;
@group(0) @binding(4) var<uniform> params:Params;
@group(0) @binding(5) var<storage,read_write> output:array<Output>;
fn sat(x:f32)->f32{return clamp(x,0.0,1.0);}
fn world_scale()->f32{return max(bitcast<f32>(params.debugQuality.y),.0625);}
// Preserve the accepted f32 operation order at authored scale. A runtime
// denominator can select a different reciprocal path even when its value is 1.
fn foliageWind(i:Instance)->f32{if(world_scale()==1.0){return sin((i.rootSize.x*.88+i.rootSize.y*.26)/216.0*6.2831853+params.timeWind.x*(.34+.34*params.timeWind.z))*params.timeWind.y;}return sin((i.rootSize.x*.88+i.rootSize.y*.26)/(216.0*world_scale())*6.2831853+params.timeWind.x*(.34+.34*params.timeWind.z))*params.timeWind.y;}
fn lightEnergy(i:Instance,p:vec2f,z:f32)->f32{var e=0.0;if(params.debugQuality.x==0u){return 0.0;}for(var k=0u;k<min(params.sizeCount.w,17u);k++){let lp=lights[k].posRadius.xyz;let Ld=vec3f(lp.x-p.x,-(lp.y-p.y),lp.z-z);let d=length(vec2f(Ld.x,Ld.y));let r=max(lights[k].posRadius.w,1.0);if(d>r){continue;}let L=normalize(Ld);let wind=foliageWind(i);let bend=wind*i.profile.x*params.shadeAmbient.x*2.1+select(0.0,bitcast<f32>(i.ids.z),bitcast<u32>(params.shadeAmbient.w)>0u);let nx=clamp(-bend*.055,-.65,.65);let nz=sqrt(max(.001,1.0-nx*nx));let ndl=max(0.0,nx*L.x+nz*L.z);let lum=dot(lights[k].colorIntensity.rgb,vec3f(.2126,.7152,.0722));var a=exp(-2.3*(d/r)*(d/r));if(lights[k].kindFlags.x>.5){if(d<=.5){continue;}let co=dot((p-lp.xy)/d,lights[k].directionCone.xy);a=smoothstep(lights[k].directionCone.w,lights[k].directionCone.z,co)*pow(max(0.0,1.0-d/r),.42);}e+=lum*lights[k].colorIntensity.w*a*(.26+.74*ndl);}return e;}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid:vec3u){let idx=gid.x;if(idx>=params.sizeCount.z){return;}let i=instances[idx];let px=clamp(i32(round(i.rootSize.x)),0,i32(params.sizeCount.x)-1);let py=clamp(i32(round(i.rootSize.y)),0,i32(params.sizeCount.y)-1);let v=textureLoad(visibilityTex,vec2i(px,py),0);let dep=textureLoad(depthTex,vec2i(px,py),0);let directVis=sat(v.y);let ambientVis=sat(v.z);let direct=lightEnergy(i,i.rootSize.xy,i.rootSize.w*.18);let illum=select(1.0,clamp(params.shadeAmbient.y*ambientVis+direct*directVis*params.timeWind.w,0.0,2.0),params.debugQuality.x!=0u);let wind=foliageWind(i);let bend=(wind*i.profile.x*params.shadeAmbient.x*2.1+select(0.0,bitcast<f32>(i.ids.z),bitcast<u32>(params.shadeAmbient.w)>0u))*world_scale();output[idx].color=vec4f(i.base.rgb*illum,i.base.a);output[idx].state=vec4f(illum,directVis,ambientVis,dep);output[idx].ids=vec4u(i.ids.x,i.ids.y,bitcast<u32>(bend),bitcast<u32>(i.aux.y));}
`;

  function advancedFoliageWGSL(){if(!Forward)throw new Error('SM-702 forward module required before advanced foliage');return Forward.bindingWGSL(1)+'\n'+WGSL.replace('output[idx].color=vec4f(i.base.rgb*illum,i.base.a);',
    'var gi=vec3f(0);var reason=0u;var surfaceVisible=true;if((i.ids.x&4u)!=0u&&(i.ids.x&8u)==0u&&params.debugQuality.x!=0u){surfaceVisible=smForwardSurfaceVisibleNative(f32(py),clamp(i.rootSize.w*.18/(SM_MAX_WORLD_Z*smForwardParams.units.x),0.0,1.0),bitcast<f32>(i.ids.w),i.aux.z,dep,smForwardParams.units.x)||i.aux.y>=.5;reason=smForwardBoundReason(vec2i(px,py));if(surfaceVisible){gi=smForwardBoundDiffuse(vec2i(px,py),i.base.rgb);}}var colour=i.base.rgb*illum+gi;if(bitcast<u32>(params.shadeAmbient.z)==8u){colour=gi;}if(bitcast<u32>(params.shadeAmbient.z)==9u){colour=vec3f(f32(reason));}if(bitcast<u32>(params.shadeAmbient.z)==10u){colour=vec3f(select(0.0,1.0,surfaceVisible));}output[idx].color=vec4f(colour,i.base.a);');}

  class WebGPUFoliagePass{
    constructor(device,{width=640,height=360,label='SM-401 foliage'}={}){if(!device)throw new TypeError('WebGPUFoliagePass requires GPUDevice');this.device=device;this.width=Math.max(1,width|0);this.height=Math.max(1,height|0);this.label=label;this.capacity=MAX_INSTANCES;this.count=0;this.lastSnapshot=null;this.closed=false;this.deviceLost=false;this._deviceEpoch=0;this.generation=0;this.invalidationCount=0;this.valid=false;this._baseGroups=[];this.forward=null;this.advancedPipeline=null;this._busy=false;this._init();this._watchDevice();}
    _init(){const d=this.device;this.instanceBuffer=d.createBuffer({label:`${this.label} instances`,size:MAX_INSTANCES*INSTANCE_STRIDE,usage:usage('STORAGE','COPY_DST')});this.outputBuffer=d.createBuffer({label:`${this.label} output`,size:MAX_INSTANCES*OUTPUT_STRIDE,usage:usage('STORAGE','COPY_SRC')});this.paramBuffer=d.createBuffer({label:`${this.label} params`,size:PARAM_BYTES,usage:usage('UNIFORM','COPY_DST')});const mod=d.createShaderModule({label:`${this.label} shader`,code:WGSL});this.pipeline=d.createComputePipeline({label:`${this.label} pipeline`,layout:'auto',compute:{module:mod,entryPoint:'main'}});this._layouts=[this.pipeline.getBindGroupLayout(0)];this.generation++;}
    sourceFromPaths(lighting,gbuffer,visibility){if(arguments.length===1&&lighting?.lighting){if(!Forward)throw new Error('SM-702 forward module required');return Forward.sourceFromPaths(lighting);}const views=gbuffer?._views?.()||{},vb=visibility?.bindings?.()||{};const lightBuffer=lighting?.registry?.require?.(Lighting.LIGHT_BUFFER_NAME)?.handle||lighting?.lightBuffer||null;return{lightBuffer,lightCount:lighting?.activeLightCount??lighting?.lastLights?.length??0,visibilityView:vb.visibility||vb.combined||null,depthView:views.depth||null};}
    upload(instances=[],motion={}){if(this.closed||this.deviceLost)throw new Error('SM-401 foliage closed or device lost');const packed=packInstances(instances,motion);this.invalidate('instances-upload');this.count=Math.min(MAX_INSTANCES,instances.length);if(packed.byteLength)this.device.queue.writeBuffer(this.instanceBuffer,0,packed);return packed.byteLength;}
    _watchDevice(){const epoch=++this._deviceEpoch,d=this.device;if(d.lost?.then)d.lost.then(()=>{if(!this.closed&&this.device===d&&this._deviceEpoch===epoch){this.deviceLost=true;this.invalidate('device-lost');}});}
    initialize(options={}){if(this.closed||this.deviceLost)throw new Error('SM-401 foliage closed or device lost');if(options.advanced&&!this.advancedPipeline){const mod=this.device.createShaderModule({label:this.label+' SM702 shader',code:advancedFoliageWGSL()});this.advancedPipeline=this.device.createComputePipeline({label:this.label+' SM702 pipeline',layout:'auto',compute:{module:mod,entryPoint:'main'}});this._advancedLayouts=[this.advancedPipeline.getBindGroupLayout(0),this.advancedPipeline.getBindGroupLayout(1)];this.forward=new Forward.BindingOwner(this.device);}return this;}
    invalidate(reason='explicit'){this.valid=false;this.invalidationCount++;this.lastInvalidationReason=reason;}
    resize(width,height){width=Math.max(1,width|0);height=Math.max(1,height|0);if(width===this.width&&height===this.height)return false;this.width=width;this.height=height;this.generation++;this._baseGroups=[];this.invalidate('resize');return true;}
    resetDevice(device){if(this.closed)throw new Error('SM-401 foliage is closed');if(!device)throw new Error('SM-401 resetDevice requires device');this.instanceBuffer.destroy?.();this.outputBuffer.destroy?.();this.paramBuffer.destroy?.();this.forward?.close();this.device=device;this.deviceLost=false;this.forward=null;this.advancedPipeline=null;this._baseGroups=[];this.count=0;this._init();this.invalidate('device-reset');this._watchDevice();}
    encode(encoder,source,settings={},time=0,debugMode='final',options={}){
      if(this.closed||this.deviceLost||!encoder)throw new Error('SM-401 live foliage and encoder required');const cfg=renderSettings({...settings,worldScale:source.worldScale??settings.worldScale}),advanced=cfg.advancedLighting;this.initialize({advanced});
      if(advanced)source=Forward.refreshSource(source,{device:this.device,width:this.width,height:this.height});
      if(!source?.lightBuffer||!source?.visibilityView||!source?.depthView)throw new Error('SM-401 requires canonical SM-204 light buffer, SM-203 depth, and SM-307 visibility');
      const p=packParams(this.width,this.height,time,cfg,this.count,source.lightCount||0,debugMode);this.device.queue.writeBuffer(this.paramBuffer,0,p);const pipeline=advanced?this.advancedPipeline:this.pipeline,layouts=advanced?this._advancedLayouts:this._layouts,entries=[{binding:0,resource:{buffer:this.instanceBuffer}},{binding:1,resource:{buffer:source.lightBuffer}},{binding:2,resource:source.visibilityView},{binding:3,resource:source.depthView},{binding:4,resource:{buffer:this.paramBuffer}},{binding:5,resource:{buffer:this.outputBuffer}}],resources=entries.map(e=>e.resource.buffer||e.resource);let cached=this._baseGroups.find(g=>g.layout===layouts[0]&&g.resources.every((r,i)=>r===resources[i]));if(!cached){cached={layout:layouts[0],resources,bind:this.device.createBindGroup({layout:layouts[0],entries})};this._baseGroups.push(cached);if(this._baseGroups.length>4)this._baseGroups.shift();}
      const forwardBind=advanced?this.forward.bind(layouts[1],source,cfg):null;if(advanced)Forward.assertFresh(source);const pass=encoder.beginComputePass({label:this.label,...(options.timestampWrites?{timestampWrites:options.timestampWrites}:{})});pass.setPipeline(pipeline);pass.setBindGroup(0,cached.bind);if(forwardBind)pass.setBindGroup(1,forwardBind);pass.dispatchWorkgroups(Math.max(1,Math.ceil(this.count/64)));pass.end();this.valid=true;this._lastCapture=advanced?source:null;this.lastSnapshot={schema:SNAPSHOT_SCHEMA,count:this.count,canonicalLightBuffer:Lighting.LIGHT_BUFFER_NAME,inputs:{canonicalDepth:true,shadowVisibility:true,incidentDiffuse:advanced&&!!source.incidentView},advancedLighting:advanced,debugMode};return this.lastSnapshot;
    }
    async render(source,settings={},time=0,debugMode='final',options={}){if(this._busy)throw new Error('SM-401 concurrent foliage render rejected');this._busy=true;const gen=this.generation,epoch=this.invalidationCount;try{const encoder=this.device.createCommandEncoder({label:this.label+' encoder'});this.encode(encoder,source,settings,time,debugMode,options);const commands=[encoder.finish()];if(this._lastCapture)Forward.assertFresh(this._lastCapture);if(options.performanceTimingScope)options.performanceTimingScope.submit(commands);else this.device.queue.submit(commands);if(options.wait!==false)await this.device.queue.onSubmittedWorkDone?.();if(this.closed||this.deviceLost||this.generation!==gen||this.invalidationCount!==epoch)throw new Error('SM-401 lifecycle changed after submission');if(this._lastCapture)Forward.assertFresh(this._lastCapture);return this.diagnostics();}catch(error){this.invalidate('render-failed');throw error;}finally{this._busy=false;}}
    async readback(){
      if(this.closed||this.deviceLost||!this.valid)throw new Error('SM-401 foliage output invalid');
      const n=Math.max(1,this.count)*OUTPUT_STRIDE;let buffer=null;
      try{
        buffer=this.device.createBuffer({label:`${this.label} readback`,size:n,usage:usage('MAP_READ','COPY_DST')});
        const encoder=this.device.createCommandEncoder();encoder.copyBufferToBuffer(this.outputBuffer,0,buffer,0,n);
        this.device.queue.submit([encoder.finish()]);await buffer.mapAsync(root?.GPUMapMode?.READ??MAP_MODE_READ);
        return new Uint8Array(buffer.getMappedRange()).slice();
      }finally{try{buffer?.unmap?.();}catch(_cleanupError){}try{buffer?.destroy?.();}catch(_cleanupError){}}
    }
    diagnostics(){return{schema:SCHEMA,count:this.count,capacity:this.capacity,instanceStride:INSTANCE_STRIDE,outputStride:OUTPUT_STRIDE,canonicalLightBuffer:Lighting.LIGHT_BUFFER_NAME,palette:'dark-teal/non-emissive',lastSnapshot:clone(this.lastSnapshot),valid:this.valid,generation:this.generation,instanceBytes:MAX_INSTANCES*INSTANCE_STRIDE,outputBytes:MAX_INSTANCES*OUTPUT_STRIDE,parameterBytes:PARAM_BYTES,resourceDiagnostics:{estimatedBytes:MAX_INSTANCES*(INSTANCE_STRIDE+OUTPUT_STRIDE)+PARAM_BYTES,resources:[{name:'sm401:instances',kind:'buffer',size:MAX_INSTANCES*INSTANCE_STRIDE,estimatedBytes:MAX_INSTANCES*INSTANCE_STRIDE},{name:'sm401:output',kind:'buffer',size:MAX_INSTANCES*OUTPUT_STRIDE,estimatedBytes:MAX_INSTANCES*OUTPUT_STRIDE},{name:'sm401:params',kind:'buffer',size:PARAM_BYTES,estimatedBytes:PARAM_BYTES}]},advancedDefaults:{enabled:false,indirectWeightMax:1,energyMax:.08},forwardResources:this.forward?.diagnostics()||null,cachedBaseBindGroups:this._baseGroups.length};}
    close(){if(this.closed)return;this.closed=true;this._deviceEpoch++;this.invalidate('close');this.forward?.close();this._baseGroups=[];this.instanceBuffer.destroy?.();this.outputBuffer.destroy?.();this.paramBuffer.destroy?.();}
  }

  return{SCHEMA,SNAPSHOT_SCHEMA,MAX_INSTANCES,INSTANCE_STRIDE,OUTPUT_STRIDE,PARAM_BYTES,CLASS_FLAGS,DEBUG_MODES,PALETTE,DEFAULTS,texturedColorReference,materialPaletteWGSL,WGSL,advancedFoliageWGSL,normalizeSettings,renderSettings,classificationFor,canonicalLightVector,rootedWeight,aggregateInteraction,interactionBend,referenceBend,shadeFoliageReference,copyActorSources,packInstances,packParams,FoliageFrameAuthority,WebGPUFoliagePass};
});
