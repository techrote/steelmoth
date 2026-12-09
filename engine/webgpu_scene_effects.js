'use strict';
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.SteelMothWebGPUSceneEffects=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){
  const SCHEMA='steelmoth-webgpu-scene-effects/v1';
  const STORAGE_KEY='steelmoth-webgpu-scene-effects-v1';
  const LEVELS=Object.freeze(['Off','Medium','High','Ultra']);
  const SHADOW_MODES=Object.freeze(['Raw','Detail','Soft']);
  const GRADES=Object.freeze(['Original','Night']);
  const DEFAULTS=Object.freeze({gtao:'Off',ssgi:'Off',atmosphere:'Off',waterLighting:false,foliageLighting:false,shadowEdges:'Soft',presentationGrade:'Night'});
  const clone=v=>v==null?v:JSON.parse(JSON.stringify(v));
  const finite=(v,f=0)=>Number.isFinite(Number(v))?Number(v):f;
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const level=v=>LEVELS.find(n=>n.toLowerCase()===String(v??'').toLowerCase())||'Off';
  function normalizeOptions(value={}){
    return{gtao:level(value.gtao),ssgi:level(value.ssgi),atmosphere:level(value.atmosphere),
      waterLighting:value.waterLighting===true,foliageLighting:value.foliageLighting===true,
      shadowEdges:SHADOW_MODES.find(n=>n.toLowerCase()===String(value.shadowEdges??DEFAULTS.shadowEdges).toLowerCase())||DEFAULTS.shadowEdges,
      presentationGrade:GRADES.find(n=>n.toLowerCase()===String(value.presentationGrade??DEFAULTS.presentationGrade).toLowerCase())||DEFAULTS.presentationGrade};
  }
  function shadowSettings(base={},options={}){
    const mode=normalizeOptions(options).shadowEdges;
    return{...base,selfShadowReconstruction:mode!=='Raw',selfShadowReconstructionStrength:mode==='Detail'?.35:mode==='Raw'?0:1};
  }
  function lightState(lights=[],worldScale=1){
    const scale=clamp(finite(worldScale,1),1/16,16);
    return lights.map(l=>({id:String(l.id),type:String(l.type),
      position:[0,1,2].map(i=>finite(l.position?.[i])/scale),radius:finite(l.radius)/scale,
      direction:[finite(l.direction?.[0],1),finite(l.direction?.[1])],
      innerCos:finite(l.innerCos,1),outerCos:finite(l.outerCos,-1),
      color:[0,1,2].map(i=>finite(l.color?.[i],1)),intensity:finite(l.intensity)})).sort((a,b)=>a.id.localeCompare(b.id));
  }
  function lightDiscontinuity(previous,current){
    if(!previous)return{reject:true,reason:'light-history-uninitialized'};
    if(previous.length!==current.length)return{reject:true,reason:'light-topology-change'};
    for(let i=0;i<current.length;i++){
      const a=previous[i],b=current[i];
      if(a.id!==b.id||a.type!==b.type)return{reject:true,reason:'light-topology-change'};
      if(Math.hypot(...a.position.map((v,k)=>v-b.position[k]))>6)return{reject:true,reason:'light-position-jump'};
      if(Math.abs(a.radius-b.radius)>Math.max(.25,a.radius*.025))return{reject:true,reason:'light-range-change'};
      if(Math.abs(a.intensity-b.intensity)>Math.max(.025,Math.abs(a.intensity)*.1))return{reject:true,reason:'light-energy-change'};
      if(a.color.some((v,k)=>Math.abs(v-b.color[k])>.015))return{reject:true,reason:'light-colour-change'};
      if(b.type==='cone'){
        const dot=a.direction[0]*b.direction[0]+a.direction[1]*b.direction[1];
        if(dot<.9945218953682733||Math.abs(a.innerCos-b.innerCos)>.0001||Math.abs(a.outerCos-b.outerCos)>.0001)return{reject:true,reason:'cone-direction-change'};
      }
    }
    return{reject:false,reason:''};
  }
  function defaultAPI(target=root){
    return{GTAO:target?.SteelMothWebGPUGTAONative,Temporal:target?.SteelMothWebGPUGTAOReadback,
      GTAOQuality:target?.SteelMothWebGPUGTAOStabilization,SSGI:target?.SteelMothWebGPUSSGI,
      Forward:target?.SteelMothWebGPUForwardLighting,Lighting:target?.SteelMothWebGPULighting,
      Atmosphere:target?.SteelMothWebGPUAtmosphere};
  }
  class WebGPUSceneEffects{
    constructor(options={}){
      if(!options.device)throw new Error('Native effects require a GPUDevice');
      this.device=options.device;this.queue=options.queue||options.device.queue;
      this.width=Math.max(1,Math.round(options.width||640));this.height=Math.max(1,Math.round(options.height||360));
      this.api=options.api||defaultAPI(options.root||root);this.options=normalizeOptions();this.closed=false;this.generation=1;
      this.frameCount=0;this.invalidationCount=0;this.lastInvalidationReason='uninitialized';this._busy=false;this.lightRevision=0;
      this.gtao=null;this.temporal=null;this.ssgi=null;this.atmosphere=null;this.previousLights=null;this.meta=null;this._direct=null;
      this.worldScale=1;this.effective={gtao:false,ssgi:false,atmosphere:false};this.lastLightDiscontinuity=null;
      const device=this.device;if(device.lost?.then)device.lost.then(()=>{if(this.device===device&&!this.closed)this.close();});
    }
    _assertOpen(){if(this.closed)throw new Error('Native effects coordinator is closed');}
    _drop(name){const p=this[name];this[name]=null;try{p?.close?.();}catch(_error){}}
    beginFrame(scene={},selection={},context={}){
      this._assertOpen();if(this._busy)throw new Error('Native effects refuse overlapping frames');
      const previousOptions=this.options;this.options=normalizeOptions(selection);
      if(this.temporal&&previousOptions.gtao!==this.options.gtao)this.temporal.invalidate('gtao-quality-change');
      if(this.ssgi&&(previousOptions.gtao!==this.options.gtao||previousOptions.shadowEdges!==this.options.shadowEdges))this.ssgi.invalidate('direct-input-option-change');
      this.worldScale=clamp(finite(scene.settings?.worldScale,1),1/16,16);
      const lit=scene.settings?.lighting!==false;
      this.effective={gtao:lit&&this.options.gtao!=='Off',ssgi:lit&&this.options.ssgi!=='Off',atmosphere:lit&&this.options.atmosphere!=='Off'};
      if(!this.effective.gtao){this._drop('temporal');this._drop('gtao');}
      if(!this.effective.ssgi)this._drop('ssgi');
      if(!this.effective.atmosphere)this._drop('atmosphere');
      const lights=this.api.Lighting?.buildCanonicalLights?.(scene,scene.settings||{})||[],current=lightState(lights,this.worldScale);
      const change=lightDiscontinuity(this.previousLights,current);if(change.reject)this.lightRevision++;
      this.previousLights=current;this.lastLightDiscontinuity=change;
      const materialKeys=['lighting','emissive','ambient','normalStrength','heightStrength','roughnessScale','metalnessScale','materialAOStrength','pbrSpecularStrength','selfShadowing','selfShadowBias','contactShadows','contactShadowStrength','shadows'];
      const materialSignature=JSON.stringify([context.quality||'Medium',...materialKeys.map(key=>scene.settings?.[key]??null)]);
      if(this.materialSignature!==materialSignature){this.lightRevision++;this.materialSignature=materialSignature;}
      const camera=[scene.frame?.cameraRevision??'fixed-room',scene.frame?.logicalSize||[this.width,this.height],this.worldScale];
      this.meta={roomId:String(scene.frame?.roomId??''),deviceGeneration:String(context.deviceGeneration??this.generation),
        backendGeneration:String(context.backendGeneration??this.generation),cameraRevision:JSON.stringify(camera),
        lightRevision:String(scene.frame?.lightRevision??'runtime')+':'+this.lightRevision};
      this.frameCount++;return this.options;
    }
    async updateAmbient(gbuffer,hierarchy){
      this._assertOpen();if(!this.effective.gtao)return null;
      if(this._busy)throw new Error('Native effects refuse overlapping ambient updates');this._busy=true;
      try{
        const A=this.api;if(!A.GTAO?.WebGPUGTAONative||!A.Temporal?.WebGPUGTAOTemporal||!A.GTAOQuality?.resolveQuality)throw new Error('Native GTAO dependencies are unavailable');
        if(!this.gtao)this.gtao=new A.GTAO.WebGPUGTAONative({device:this.device,queue:this.queue,width:this.width,height:this.height});
        if(!this.temporal)this.temporal=new A.Temporal.WebGPUGTAOTemporal({device:this.device,queue:this.queue,width:this.width,height:this.height,statsMode:'deferred',statsSlots:3,counterMode:'aggregated'});
        const quality=A.GTAOQuality.resolveQuality(this.options.gtao);
        await this.gtao.update(this.gtao.sourceFromPaths(hierarchy,gbuffer),{...quality.gtao,worldScale:this.worldScale,wait:false});this._assertOpen();
        await this.temporal.update(this.temporal.sourceFromPaths(this.gtao,hierarchy,gbuffer),{quality:quality.name,meta:this.meta,statsMode:'deferred',wait:false});this._assertOpen();
        return this.temporal;
      }finally{this._busy=false;}
    }
    ambientProducer(){return this.effective.gtao&&this.temporal?.valid?this.temporal:null;}
    async resolveColour(lighting,gbuffer,hierarchy,visibility){
      this._assertOpen();const texture=lighting.outputTexture();
      if(this._direct?.texture!==texture)this._direct={texture,view:texture.createView()};
      if(!this.effective.ssgi)return this._direct.view;
      if(this._busy)throw new Error('Native effects refuse overlapping indirect updates');this._busy=true;
      try{
        if(!this.api.SSGI?.WebGPUSSGI)throw new Error('Native SSGI dependency is unavailable');
        if(!this.ssgi)this.ssgi=new this.api.SSGI.WebGPUSSGI({device:this.device,queue:this.queue,width:this.width,height:this.height});
        const source=this.ssgi.sourceFromPaths(hierarchy,gbuffer,this._direct.view,visibility);
        await this.ssgi.update(source,{enabled:true,quality:this.options.ssgi,worldScale:this.worldScale,pixelScale:this.worldScale,meta:this.meta,wait:false});this._assertOpen();
        return this.ssgi.bindings().composed;
      }finally{this._busy=false;}
    }
    async updateAtmosphere(scene,hierarchy,gbuffer,dso){
      this._assertOpen();if(!this.effective.atmosphere)return null;
      if(this._busy)throw new Error('Native effects refuse overlapping atmosphere updates');this._busy=true;
      try{
        if(!this.api.Atmosphere?.WebGPUAtmosphere)throw new Error('Native atmosphere dependency is unavailable');
        if(!this.atmosphere)this.atmosphere=new this.api.Atmosphere.WebGPUAtmosphere({device:this.device,queue:this.queue,width:this.width,height:this.height});
        const source=this.atmosphere.sourceFromPaths(hierarchy,gbuffer,dso,scene,scene.settings||{});
        await this.atmosphere.update(source,{enabled:true,quality:this.options.atmosphere,worldScale:this.worldScale,wait:false});this._assertOpen();
        return this.atmosphere;
      }finally{this._busy=false;}
    }
    encodeAtmosphere(encoder,targetView){this._assertOpen();return this.effective.atmosphere&&this.atmosphere?.valid?this.atmosphere.encode(encoder,targetView):false;}
    forwardSource(lighting,gbuffer,hierarchy,visibility,opaqueResolvedView){
      this._assertOpen();if(!this.api.Forward?.sourceFromPaths)throw new Error('Native forward lighting dependency is unavailable');
      return this.api.Forward.sourceFromPaths({lighting,gbuffer,hierarchy,visibility,ssgi:this.effective.ssgi?this.ssgi:null,opaqueResolvedView,worldScale:this.worldScale});
    }
    invalidate(reason='explicit'){
      this._assertOpen();this.invalidationCount++;this.lastInvalidationReason=String(reason);this.previousLights=null;this.meta=null;
      for(const p of [this.gtao,this.temporal,this.ssgi,this.atmosphere])p?.invalidate?.(reason);
    }
    diagnostics(){
      return{schema:SCHEMA,closed:this.closed,extent:{width:this.width,height:this.height},generation:this.generation,options:clone(this.options),
        effective:{...this.effective},frameCount:this.frameCount,meta:clone(this.meta),lastLightDiscontinuity:clone(this.lastLightDiscontinuity),
        invalidationCount:this.invalidationCount,lastInvalidationReason:this.lastInvalidationReason,
        gtao:this.gtao?.diagnostics?.()||null,temporal:this.temporal?.diagnostics?.()||null,ssgi:this.ssgi?.diagnostics?.()||null,atmosphere:this.atmosphere?.diagnostics?.()||null,
        policy:'Independent opt-in effects; canonical native ownership and lights; one ambient composition; direct-only SSGI colour history; no Auto admission change.',
        historyPolicy:'Room/device/backend/camera changes reject history. Light topology, colour/energy/range discontinuities, movement over 6 authored units or cone turns over 6 degrees reject SSGI history. Small continuous light motion retains bounded one-frame colour donors.',
        targetHardwareEvidence:false};
    }
    close(){if(this.closed)return;this.closed=true;this.generation++;for(const name of ['temporal','gtao','ssgi','atmosphere'])this._drop(name);this.previousLights=null;this.meta=null;this._direct=null;}
  }
  function createRuntime(options={}){
    const target=options.root||null,location=options.location||target?.location||null;
    let storage=options.storage||null;try{storage=storage||target?.localStorage||null;}catch(_error){}
    let selection=normalizeOptions(),source='default',revision=0;
    try{const saved=storage?.getItem?.(STORAGE_KEY);if(saved){selection=normalizeOptions(JSON.parse(saved));source='storage';}}catch(_error){}
    try{const query=new URLSearchParams(location?.search||''),read={gtao:'webgpuGTAO',ssgi:'webgpuSSGI',atmosphere:'webgpuAtmosphere',waterLighting:'webgpuWaterLighting',foliageLighting:'webgpuFoliageLighting',shadowEdges:'webgpuShadowEdges',presentationGrade:'webgpuPresentationGrade'};
      for(const [name,key]of Object.entries(read))if(query.has(key)){const value=query.get(key);selection[name]=/Lighting$/.test(name)?value==='1'||value==='true':value;source='query';}
      selection=normalizeOptions(selection);
    }catch(_error){}
    const runtime={schema:SCHEMA+'/runtime',source,
      get revision(){return revision;},
      settings(){return{...selection};},
      setOptions(value,{persist=true,source:from='runtime'}={}){
        const next=normalizeOptions({...selection,...value});if(JSON.stringify(next)!==JSON.stringify(selection)){selection=next;revision++;}
        runtime.source=from;if(persist)try{storage?.setItem?.(STORAGE_KEY,JSON.stringify(selection));}catch(_error){}
        runtime.updateControls();return runtime.diagnostics();
      },
      diagnostics(){return{schema:SCHEMA+'/runtime',options:{...selection},revision,selectionSource:runtime.source,autoWebGPUEnabled:false};},
      installControls(){
        const doc=target?.document,grid=doc?.querySelector?.('#graphicsMenu .settingsGrid');if(!grid)return false;
        let section=doc.querySelector('#webgpuEffectsSettings');
        if(!section){
          section=doc.createElement('section');section.id='webgpuEffectsSettings';const title=doc.createElement('h3');title.textContent='WEBGPU EFFECTS';section.appendChild(title);
          for(const [name,label,choices]of [['gtao','Ambient occlusion',LEVELS],['ssgi','Indirect light',LEVELS],['atmosphere','Flashlight atmosphere',LEVELS],['shadowEdges','Shadow edges',SHADOW_MODES],['presentationGrade','Night visibility',GRADES]]){
            const row=doc.createElement('label');row.className='webgpuEffectSelectRow';row.textContent=label+' ';const select=doc.createElement('select');select.id='webgpuEffect_'+name;
            for(const choice of choices){const option=doc.createElement('option');option.value=choice;option.textContent=choice;select.appendChild(option);}
            select.addEventListener('change',()=>runtime.setOptions({[name]:select.value},{source:'ui'}));row.appendChild(select);section.appendChild(row);
          }
          for(const [name,label]of [['waterLighting','Water lighting'],['foliageLighting','Foliage indirect light']]){
            const row=doc.createElement('label'),caption=doc.createElement('span'),input=doc.createElement('input');row.className='toggleRow';caption.textContent=label;input.type='checkbox';input.id='webgpuEffect_'+name;
            input.addEventListener('change',()=>runtime.setOptions({[name]:input.checked},{source:'ui'}));row.appendChild(caption);row.appendChild(input);section.appendChild(row);
          }
          const status=doc.createElement('div');status.className='settingsNote';status.id='webgpuEffectsStatus';section.appendChild(status);
          const quality=doc.querySelector('#webgpuQualitySettings');if(quality?.parentNode===grid&&quality.nextSibling)grid.insertBefore(section,quality.nextSibling);else grid.appendChild(section);
        }
        runtime.updateControls();return true;
      },
      updateControls(){
        const doc=target?.document;if(!doc)return;
        for(const [name,value]of Object.entries(selection)){const control=doc.querySelector('#webgpuEffect_'+name);if(control){if(typeof value==='boolean')control.checked=value;else control.value=value;}}
        const status=doc.querySelector('#webgpuEffectsStatus');if(status)status.textContent='Independent settings apply when WebGPU is selected.';
      }
    };
    return runtime;
  }
  function installRuntimeIntegration(target=root,options={}){
    if(!target)return null;if(target.steelMothWebGPUEffectsRuntime?.schema===SCHEMA+'/runtime')return target.steelMothWebGPUEffectsRuntime;
    const runtime=createRuntime({...options,root:target});target.steelMothWebGPUEffectsRuntime=runtime;
    const attach=()=>runtime.installControls();if(!attach()&&typeof target.setInterval==='function'){let attempts=0;const timer=target.setInterval(()=>{if(attach()||++attempts>=600)target.clearInterval?.(timer);},16);}
    return runtime;
  }
  return{SCHEMA,STORAGE_KEY,LEVELS,SHADOW_MODES,GRADES,DEFAULTS,normalizeOptions,shadowSettings,lightState,lightDiscontinuity,WebGPUSceneEffects,createRuntime,installRuntimeIntegration};
});
