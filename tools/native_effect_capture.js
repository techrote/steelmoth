'use strict';

// Observer for real, already-played ordinary game state. Full cases replay the
// exact captured RenderScene through the production presenter. Grade optics
// reuse one copied HDR world and the original production post/overlay stages.
(() => {
  const BASE = Object.freeze({gtao:'Off',ssgi:'Off',atmosphere:'Off',waterLighting:false,
    foliageLighting:false,shadowEdges:'Soft',presentationGrade:'Night'});
  const CASES = Object.freeze([
    {name:'original',options:{...BASE,presentationGrade:'Original'}},
    {name:'night',options:{...BASE}},
    {name:'shadow-raw',options:{...BASE,shadowEdges:'Raw'}},
    {name:'shadow-detail',options:{...BASE,shadowEdges:'Detail'}},
    {name:'shadow-soft',options:{...BASE,shadowEdges:'Soft'}},
    {name:'gtao-only',options:{...BASE,gtao:'Medium'}},
    {name:'ssgi-only',options:{...BASE,ssgi:'Medium'}},
    {name:'water-only',options:{...BASE,waterLighting:true}},
    {name:'foliage-only',options:{...BASE,foliageLighting:true}},
    {name:'ssgi-water',options:{...BASE,ssgi:'Medium',waterLighting:true}},
    {name:'ssgi-foliage',options:{...BASE,ssgi:'Medium',foliageLighting:true}},
    {name:'atmosphere-only',options:{...BASE,atmosphere:'Medium'}},
    {name:'all-effects',options:{...BASE,gtao:'Medium',ssgi:'Medium',atmosphere:'Medium',waterLighting:true,foliageLighting:true,shadowEdges:'Detail'}},
  ]);
  function canonical(value) {
    if (ArrayBuffer.isView(value)) return Array.from(value, canonical);
    if (Array.isArray(value)) return value.map(item => canonical(item ?? null));
    if (value && typeof value === 'object') {
      const result = {};
      for (const key of Object.keys(value).sort()) if (value[key] !== undefined) result[key] = canonical(value[key]);
      return result;
    }
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('non-finite capture identity');
    return value;
  }
  const stable = value => JSON.stringify(canonical(value));
  async function digest(value) {
    const bytes = value instanceof Uint8Array ? value : new TextEncoder().encode(stable(value));
    const raw = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(raw), value => value.toString(16).padStart(2,'0')).join('');
  }
  class NativeEffectCapture {
    constructor(campaign) {
      if (!campaign || campaign.expectedBackend !== 'webgpu') throw new Error('ordinary native campaign required');
      this.campaign=campaign;this.runtime=globalThis.steelMothWebGPUEffectsRuntime;
      this.presenter=campaign.runtime.presenter;
      if (!this.runtime?.setOptions || !this.presenter?.effects || !this.presenter?.api?.NightGrade) throw new Error('native effects/grade production API unavailable');
      this.originalOptions=this.runtime.settings();this.closed=false;
      this.report={schema:'steelmoth-native-effects-capture/v1',ok:false,cases:[],gradePairs:[],
        physicalAcceptance:false,visualAcceptance:false,performanceAcceptance:false,phase:'constructed',stages:[],
        boundary:'Frozen ordinary-game state reached by actual controls. Full cases replay the exact production RenderScene; grade pairs replay production post and overlays from one copied actual HDR world. Effects/grade comparisons change quality and cannot establish matched-quality optimization speedups.'};
    }
    stage(label) {
      this.report.phase=String(label);
      if(this.report.stages.length<128)this.report.stages.push({phase:this.report.phase,observerTimeMs:performance.now()});
      console.info('NATIVE_EFFECT_OBSERVER_PHASE',this.report.phase);
    }
    assertHeld(label) {
      const c=this.campaign,p=this.presenter;
      c.healthy(label);
      if (c.runtime.presenter!==p || p.closed || c.runtime.presentationBackend!=='webgpu') throw new Error(label+': native presenter changed');
      if (this.progress && stable(c.progress())!==this.progress) throw new Error(label+': gameplay state moved during matched capture');
      if (this.graphics && stable(c.game.graphics)!==this.graphics) throw new Error(label+': authored quality settings changed');
      if (this.extent && (p.width!==this.extent[0]||p.height!==this.extent[1])) throw new Error(label+': native extent changed');
      if (this.sceneIdentity && stable(this.frozenScene)!==this.sceneIdentity) throw new Error(label+': frozen RenderScene changed');
      if (this.quality && p.diagnostics().quality!==this.quality) throw new Error(label+': native quality preset changed');
    }
    async frame(label) {
      const c=this.campaign,p=this.presenter;
      this.stage('frame:'+label+':before');
      await c.idle(label);this.assertHeld(label);
      const before=p.completedFrames;
      if (!p.consume(this.frozenScene)) throw new Error(label+': production presenter refused frozen ordinary scene');
      await c.idle(label);
      if (p.completedFrames!==before+1) throw new Error(label+': exactly one completed native frame required');
      this.assertHeld(label);
      this.stage('frame:'+label+':completed');return p.completedFrames;
    }
    async initialize() {
      const c=this.campaign,p=this.presenter;
      this.stage('initialize:idle');await c.idle('effects initialization');c.keys();
      this.runtime.setOptions(CASES[0].options,{persist:false,source:'ordinary-matched-capture'});
      const originalFrames=p._sourceFrames,originalPost=p.post.render,self=this;
      p._sourceFrames=function(...args){const result=originalFrames.apply(this,args);self.overlayFrames=result;return result;};
      p.post.render=function(options){self.postInput={settings:structuredClone(options.settings),grade:[...(options.grade||[1,1,1])]};return originalPost.call(this,options);};
      try { this.stage('initialize:ordinary-frame');await c.render('ordinary frame to freeze');this.stage('initialize:ordinary-frame-completed'); }
      finally { p._sourceFrames=originalFrames;p.post.render=originalPost; }
      if (!this.overlayFrames || !this.postInput) throw new Error('production post/overlay input observation failed');
      this.stage('initialize:freeze-and-hash-input');this.frozenScene=structuredClone(c.game.renderScene);
      this.sceneIdentity=stable(this.frozenScene);this.progress=stable(c.progress());
      this.graphics=stable(c.game.graphics);this.extent=[p.width,p.height];this.quality=p.diagnostics().quality;
      this.report.identity={sceneSha256:await digest(this.frozenScene),gameplaySha256:await digest(c.progress()),
        graphicsSha256:await digest(c.game.graphics),extent:this.extent,quality:this.quality,
        logicalTimeMs:this.frozenScene.frame.timeMs,room:this.frozenScene.frame.roomId,
        progress:structuredClone(c.progress()),authoredSettings:structuredClone(c.game.graphics)};
      this.stage('initialize:input-hashed');p.effects.invalidate('ordinary-matched-capture-initial');p.bloomTemporal.invalidate('ordinary-matched-capture-initial');
      await this.frame('frozen grade source 1');await this.frame('frozen grade source 2');await this.frame('frozen grade source 3');
      if(p.world.format!=='rgba16float')throw new Error('expected actual production RGBA16F world for exact HDR identity');
      this.frozenWorld=p.device.createTexture({label:'observer:frozen-ordinary-HDR',size:{width:p.width,height:p.height},
        format:p.world.format,usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.COPY_SRC|GPUTextureUsage.TEXTURE_BINDING});
      const encoder=p.device.createCommandEncoder({label:'observer:copy-ordinary-HDR'});
      encoder.copyTextureToTexture({texture:p.world},{texture:this.frozenWorld},{width:p.width,height:p.height});
      this.stage('gpu-copy-or-grade:submitted');p.queue.submit([encoder.finish()]);await p.queue.onSubmittedWorkDone();this.stage('gpu-copy-or-grade:completed');
      const rowBytes=p.width*8,bytesPerRow=Math.ceil(rowBytes/256)*256;
      const buffer=p.device.createBuffer({label:'observer:HDR-identity',size:bytesPerRow*p.height,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      try {
        const read=p.device.createCommandEncoder({label:'observer:read-frozen-HDR'});
        read.copyTextureToBuffer({texture:this.frozenWorld},{buffer,bytesPerRow,rowsPerImage:p.height},{width:p.width,height:p.height});
        this.stage('initialize:HDR-readback-submitted');p.queue.submit([read.finish()]);await buffer.mapAsync(GPUMapMode.READ);this.stage('initialize:HDR-readback-mapped');
        const mapped=new Uint8Array(buffer.getMappedRange()),pixels=new Uint8Array(rowBytes*p.height);
        for(let y=0;y<p.height;y++)pixels.set(mapped.subarray(y*bytesPerRow,y*bytesPerRow+rowBytes),y*rowBytes);
        this.report.identity.frozenHDRSha256=await digest(pixels);
        this.report.identity.frozenHDRFormat=p.world.format;
        this.report.identity.frozenHDRBytes=pixels.length;
        buffer.unmap();
      } finally { buffer.destroy(); }
      this.assertHeld('frozen HDR prepared');this.stage('initialize:complete');return this.report.identity;
    }
    async grade(mode) {
      if(!['Original','Night'].includes(mode)||!this.frozenWorld)throw new Error('frozen grade mode/input unavailable');
      this.stage('grade:'+mode+':begin');const c=this.campaign,p=this.presenter,frames=this.overlayFrames;
      await c.idle('grade optics');this.assertHeld('grade optics');
      const options={...CASES[0].options,presentationGrade:mode};
      this.runtime.setOptions(options,{persist:false,source:'ordinary-frozen-HDR-grade'});
      const encoder=p.device.createCommandEncoder({label:'observer:production-grade-'+mode});
      const output=p.context.getCurrentTexture().createView();
      const settings=p.api.NightGrade.apply(this.postInput.settings,mode);
      p.post.render({encoder,sceneView:this.frozenWorld.createView(),outputView:output,
        settings,grade:this.postInput.grade,raw:false});
      p.fx.overlay.uploadFrame(frames.overlay);
      p.fx.overlay.renderStage('post-effects',{encoder,targetView:output,frame:frames.overlay});
      p.fx.topLegacy.uploadFrame(frames.legacy);p.fx.topHd.uploadFrame(frames.hd);
      for(const stage of ['top-additive','top-alpha']){
        p.fx.topLegacy.renderStage(stage,{encoder,targetView:output,frame:frames.legacy,atlasView:p.legacyTexture.createView()});
        p.fx.topHd.renderStage(stage,{encoder,targetView:output,frame:frames.hd,atlasView:p.gb.atlas.albedo.createView()});
      }
      for(const stage of ['objective','guide'])p.fx.overlay.renderStage(stage,{encoder,targetView:output,frame:frames.overlay});
      this.stage('gpu-copy-or-grade:submitted');p.queue.submit([encoder.finish()]);await p.queue.onSubmittedWorkDone();this.stage('gpu-copy-or-grade:completed');
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      this.assertHeld('grade optics completed');
      const item={name:'grade-'+mode.toLowerCase(),kind:'frozen-HDR-production-post-and-all-overlays',
        options:this.runtime.settings(),optionsSha256:await digest(this.runtime.settings()),
        sceneSha256:this.report.identity.sceneSha256,gameplaySha256:this.report.identity.gameplaySha256,
        graphicsSha256:this.report.identity.graphicsSha256,frozenHDRSha256:this.report.identity.frozenHDRSha256,
        queueCompleted:true,observerSubmissions:1,presenterCompletedFrames:p.completedFrames,
        grade:p.api.NightGrade.diagnostics(this.postInput.settings,mode),postSettings:settings,
        boundary:'One unchanged copied HDR input; full original GPU top/effect/objective/guide overlays. This is an optical grade comparison, not a full-frame performance sample.'};
      this.report.gradePairs.push(item);this.stage('grade:'+mode+':complete');return item;
    }
    async fullCase(name) {
      this.stage('case:'+name+':begin');const specification=CASES.find(item=>item.name===name);
      if(!specification)throw new Error('unknown native capture case '+name);
      const p=this.presenter,c=this.campaign;
      await c.idle(name);this.assertHeld(name);
      const priorProducers=Object.fromEntries(['gtao','temporal','ssgi','atmosphere'].map(key=>[key,p.effects[key]]));
      this.runtime.setOptions(specification.options,{persist:false,source:'ordinary-matched-capture'});
      p.effects.invalidate('capture-case:'+name);p.bloomTemporal.invalidate('capture-case:'+name);
      const before=p.completedFrames;
      for(let i=0;i<3;i++)await this.frame(name+' settle '+i);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const actual=this.runtime.settings();
      if(stable(actual)!==stable(specification.options))throw new Error(name+': native options differ from requested controls');
      const diagnostics=p.diagnostics();
      if(['gtao','ssgi','atmosphere'].some(key=>diagnostics.effects.effective[key]!==(actual[key]!=='Off')))throw new Error(name+': effects effective flags disagree');
      const expected={gtao:actual.gtao!=='Off',temporal:actual.gtao!=='Off',ssgi:actual.ssgi!=='Off',atmosphere:actual.atmosphere!=='Off'},producerLifecycle={};
      for(const [key,required] of Object.entries(expected)){
        const producer=p.effects[key],prior=priorProducers[key];
        const state={expected:required,allocated:!!producer,valid:producer?.valid===true,
          closed:producer?.closed===true,priorAllocated:!!prior,retiredWhenOff:required?null:!prior||prior.closed===true};
        if(required?(!state.allocated||!state.valid||state.closed):(state.allocated||!state.retiredWhenOff))throw new Error(name+': optional producer lifecycle disagrees for '+key);
        producerLifecycle[key]=state;
      }
      let ssgiOpaqueInput=null;
      if(expected.ssgi){
        this.stage('case:'+name+':SSGI-input-readback');
        const readback=await p.effects.ssgi.readback('composed'),bytes=new Uint8Array(readback.data.buffer,readback.data.byteOffset,readback.data.byteLength);
        ssgiOpaqueInput={sha256:await digest(bytes),width:readback.width,height:readback.height,
          bytes:bytes.length,format:'rgba16float decoded to float32',boundary:'Untimed production opaque SSGI input; receiver toggles must not change this source.'};
        this.assertHeld(name+': SSGI input fingerprint');
      }
      const item={name,kind:'full-production-presenter-frozen-ordinary-scene',options:actual,
        optionsSha256:await digest(actual),sceneSha256:this.report.identity.sceneSha256,
        gameplaySha256:this.report.identity.gameplaySha256,graphicsSha256:this.report.identity.graphicsSha256,
        extent:[p.width,p.height],quality:this.quality,completedFrames:p.completedFrames-before,
        temporalHistory:'Explicitly invalidated, then three completed frames; SSGI includes real prior direct-colour donors.',
        producerLifecycle,ssgiOpaqueInput,diagnostics,settings:structuredClone(c.game.graphics)};
      this.report.cases.push(item);this.stage('case:'+name+':complete');return item;
    }
    async close() {
      if(this.closed)return this.report;
      this.closed=true;
      try{
        this.runtime.setOptions(this.originalOptions,{persist:false,source:'ordinary-capture-restore'});
        if(this.frozenScene&&this.extent&&this.presenter&&!this.presenter.closed&&this.campaign.runtime.presentationBackend==='webgpu'){
          await this.frame('restored original native controls');
          this.assertHeld('capture restore');
        }
      } finally {this.frozenWorld?.destroy?.();this.frozenWorld=null;}
      this.report.controlsRestored=stable(this.runtime.settings())===stable(this.originalOptions);
      this.report.ok=this.report.controlsRestored&&this.report.cases.length===CASES.length&&this.report.gradePairs.length===2;
      return this.report;
    }
  }
  const api={NativeEffectCapture,cases:CASES,canonical,stable,digest};
  globalThis.SteelMothNativeEffectCapture=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})();
