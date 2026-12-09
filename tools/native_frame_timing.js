'use strict';
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root){root.SteelMothNativeFrameTiming=api;root.nativeMeasureFrames=api.measureFrames;}
})(typeof globalThis!=='undefined'?globalThis:this,function(root){
  const SCHEMA='steelmoth-native-frame-timing/v1';
  const clone=v=>JSON.parse(JSON.stringify(v));
  function stats(values){
    if(!Array.isArray(values)||!values.length||values.some(v=>!Number.isFinite(v)||v<0))throw new Error('every retained timing must be finite and nonnegative');
    const sorted=values.slice().sort((a,b)=>a-b),n=sorted.length;
    return{count:n,meanMs:sorted.reduce((a,b)=>a+b,0)/n,medianMs:sorted[Math.ceil(n*.5)-1],p95Ms:sorted[Math.ceil(n*.95)-1],minMs:sorted[0],maxMs:sorted[n-1]};
  }
  function replaceMethod(target,name,wrapper){
    const own=Object.getOwnPropertyDescriptor(target,name),original=target[name];
    if(typeof original!=='function')throw new Error('missing method '+name);
    Object.defineProperty(target,name,{configurable:true,writable:true,value:wrapper(original)});
    const installed=target[name];let restored=false;
    return()=>{if(restored)return true;if(target[name]!==installed)return false;
      if(own)Object.defineProperty(target,name,own);else delete target[name];
      restored=true;return target[name]===original;};
  }
  function observeEncoders(device){
    const labels=new WeakMap();
    const restore=replaceMethod(device,'createCommandEncoder',original=>function(descriptor={}){
      const encoder=original.call(this,descriptor);
      const label=String(descriptor.label||'unlabelled').slice(0,240);
      let restoreFinish;
      restoreFinish=replaceMethod(encoder,'finish',finish=>function(...args){
        try{const buffer=finish.apply(this,args);labels.set(buffer,String(args[0]?.label||label));return buffer;}
        finally{restoreFinish();}
      });
      return encoder;
    });
    return{labels,restore};
  }
  function observeQueue(queue,scope,labels,limit=32){
    if(!Number.isSafeInteger(limit)||limit<1||limit>32)throw new Error('command timing bound must be 1..32');
    const report={submissions:0,commandBuffers:0,unmeasuredSubmissions:0,uploads:{writeBuffer:0,writeTexture:0,copyExternalImageToTexture:0,sourceBytes:0},restored:false};
    const undo=[];
    try{
      undo.push(replaceMethod(queue,'submit',original=>function(buffers){
        if(this!==queue)return original.call(this,buffers);
        const values=Array.from(buffers);report.submissions++;report.commandBuffers+=values.length;
        if(!values.length||report.submissions>limit){report.unmeasuredSubmissions++;return original.call(queue,values);}
        scope.submit(values,{submission:report.submissions,labels:values.map(b=>labels?.get(b)||String(b.label||'unlabelled'))});
      }));
      for(const name of ['writeBuffer','writeTexture','copyExternalImageToTexture']){
        if(typeof queue[name]!=='function')continue;
        undo.push(replaceMethod(queue,name,original=>function(...args){
          const result=original.apply(this,args);
          if(this===queue){
            report.uploads[name]++;
            if(name==='writeTexture')report.uploads.sourceBytes+=Number(args[1]?.byteLength||0);
            if(name==='writeBuffer'){
              const data=args[2],element=Number(data?.BYTES_PER_ELEMENT||1),offset=Number(args[3]||0)*element;
              report.uploads.sourceBytes+=args[4]==null?Math.max(0,Number(data?.byteLength||0)-offset):Number(args[4])*element;
            }
          }
          return result;
        }));
      }
    }catch(error){for(const restore of undo.reverse())restore();throw error;}
    return{report,restore(){const states=undo.reverse().map(restore=>restore());report.restored=states.every(Boolean);return report.restored;}};
  }
  async function sha(bytes){
    const data=typeof bytes==='string'?new TextEncoder().encode(bytes):bytes;
    return Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('');
  }
  function sceneValue(game,presenter){
    const scene=game.renderScene;
    if(!scene)throw new Error('ordinary RenderScene missing');
    return{roomId:scene.frame?.roomId,logicalSize:scene.frame?.logicalSize,timeMs:scene.frame?.timeMs,
      sprites:scene.sprites,lights:scene.lights,playerCone:scene.playerCone,occluders:scene.occluders,
      settings:scene.settings,post:scene.post,proceduralLayers:scene.proceduralLayers,overlays:scene.overlays,
      extent:[presenter.width,presenter.height],quality:root.steelMothWebGPUQualityRuntime?.preset,
      effects:root.steelMothWebGPUEffectsRuntime?.settings?.()||null};
  }
  async function worldHash(presenter){
    const device=presenter.device,texture=presenter.world,w=presenter.width,h=presenter.height;
    if(!texture||texture.format!=='rgba16float')throw new Error('exact HDR world texture required for matched-quality comparison');
    const row=w*8,pitch=Math.ceil(row/256)*256;
    const buffer=device.createBuffer({label:'NativeTiming:untimed-HDR-readback',size:pitch*h,usage:root.GPUBufferUsage.COPY_DST|root.GPUBufferUsage.MAP_READ});
    let mapped=false;
    try{
      const encoder=device.createCommandEncoder({label:'NativeTiming:untimed-HDR-copy'});
      encoder.copyTextureToBuffer({texture},{buffer,bytesPerRow:pitch,rowsPerImage:h},{width:w,height:h,depthOrArrayLayers:1});
      device.queue.submit([encoder.finish()]);await buffer.mapAsync(root.GPUMapMode.READ);mapped=true;
      const bytes=new Uint8Array(buffer.getMappedRange()),packed=new Uint8Array(row*h);
      for(let y=0;y<h;y++)packed.set(bytes.subarray(y*pitch,y*pitch+row),y*row);
      return{sha256:await sha(packed),format:texture.format,width:w,height:h,bytes:packed.length};
    }finally{if(mapped)buffer.unmap();buffer.destroy();}
  }
  function requireInteger(value,min,max,name){
    if(!Number.isSafeInteger(value)||value<min||value>max)throw new Error(name+' must be '+min+'..'+max);
  }
  async function measureFrames(raw={}){
    const options={warmup:10,samples:30,label:'ordinary-scene',kernelMode:'reference',frameBoundary:'replay',...raw};
    requireInteger(options.warmup,1,1000,'warmup');requireInteger(options.samples,2,2000,'samples');
    if(!['reference','bounded'].includes(options.kernelMode))throw new Error('unknown kernel mode');
    if(!['replay','ordinary'].includes(options.frameBoundary))throw new Error('unknown frame boundary');
    const Accounting=root.SteelMothNativeFrameAccounting;
    if(!Accounting)throw new Error('load native_frame_accounting.js before frame measurement');
    const campaign=root.nativeCampaign,game=root.game,runtime=root.steelMothBackendRuntime,p=runtime?.presenter,capture=root.nativeEffectCapture;
    const result={schema:SCHEMA,ok:false,physicalAcceptance:false,performanceAcceptance:false,configuration:options,rawFrames:[],coverage:[],ordinaryFrames:[],errors:[]};
    let perf=null,encoders=null;
    const started=performance.now();
    try{
      if(!campaign||campaign.game!==game||!campaign.originalLoop||runtime?.presentationBackend!=='webgpu'||!p?.ready||p.closed||capture?.presenter!==p||!capture?.frozenScene)throw new Error('started ordinary native campaign and frozen actual scene observer required');
      capture.assertHeld('timing preflight');
      if(root.__smNativeStageProbe)throw new Error('serialized producer diagnostic is forbidden for timing');
      const Perf=root.SteelMothWebGPUPerformance?.WebGPUPerformanceInstrumentation;
      if(!Perf)throw new Error('production timestamp instrumentation must be loaded');
      await campaign.idle('timing preflight');
      p.bloom.setKernelMode(options.kernelMode);
      p.bloom.invalidate('matched-kernel-start');p.bloomTemporal.invalidate('matched-kernel-start');p.effects?.invalidate('matched-kernel-start');
      const originalSubmit=p.queue.submit;
      perf=new Perf({device:p.device,queue:{submit:buffers=>originalSubmit.call(p.queue,buffers)},maxPasses:1,maxFrames:options.samples,maxCommandSpansPerPass:32,readbackRingSize:3,labelPrefix:'NativeMatchedTiming'});
      if(!perf.timestampSupported)throw new Error('timestamp-query unavailable; CPU/FPS cannot substitute');
      encoders=observeEncoders(p.device);
      const initialFrames=p.completedFrames,initialDrops=p.droppedFrames,initialProgress=JSON.stringify(campaign.progress()),frozenNow=campaign.now;
      const expectedScene=JSON.stringify(Accounting.normalizedScene(capture.frozenScene));
      const identityScene=()=>options.frameBoundary==='ordinary'?Accounting.normalizedScene(game.renderScene):capture.frozenScene;
      const fingerprint=()=>sha(JSON.stringify({scene:identityScene(),extent:[p.width,p.height],quality:root.steelMothWebGPUQualityRuntime?.preset,effects:root.steelMothWebGPUEffectsRuntime?.settings?.()}));
      async function frame(){
        await campaign.idle('timing frame start');
        const before=p.completedFrames;let ordinary=null;
        if(options.frameBoundary==='ordinary')ordinary=await Accounting.ordinaryFrame({game,presenter:p,runtime,timeMs:frozenNow,timeoutMs:campaign.options.frameTimeoutMs});
        else{if(!p.consume(capture.frozenScene))throw new Error('native presenter refused the exact ordinary scene');await campaign.idle('timing frame completion');}
        if(runtime.presenter!==p||p.completedFrames!==before+1||p.droppedFrames!==initialDrops||campaign.now!==frozenNow||JSON.stringify(campaign.progress())!==initialProgress)throw new Error('frame/gameplay integrity changed during timing');
        campaign.healthy('timing frame');return ordinary;
      }
      function assertOrdinaryScene(){
        if(options.frameBoundary!=='ordinary')return;
        const actual=Accounting.normalizedScene(game.renderScene);
        if(JSON.stringify(actual)!==expectedScene){
          // Preserve the causal witness only on failure, outside timed work.
          // The equality contract remains exact; no changed field is ignored.
          result.workloadMismatch={expected:JSON.parse(expectedScene),actual:clone(actual),
            deliverySequences:{expected:capture.frozenScene.frame.sequence,actual:game.renderScene.frame.sequence}};
          throw new Error('ordinary Game.render changed the captured workload; only frame.sequence may differ');
        }
      }
      for(let i=0;i<options.warmup;i++){await frame();assertOrdinaryScene();}
      result.sceneFingerprintBefore=await fingerprint();
      result.configuration.renderSettings=clone(capture.frozenScene.settings);
      result.configuration.replay=options.frameBoundary==='ordinary'?'Original Game.render at frozen simulation time through normal RenderScene bridge and original presenter drain; CPU scene preparation included, only delivery sequence excluded from workload fingerprint':'Exact RenderScene captured by ordinary Game.render, replayed through unchanged production presenter.consume; CPU scene preparation excluded';
      result.configuration.inputIdentity=clone(capture.report.identity);
      result.configuration.effects=root.steelMothWebGPUEffectsRuntime?.settings?.()||null;
      result.configuration.extent=[p.width,p.height];result.configuration.room=game.room.key;
      for(let i=0;i<options.samples;i++){
        await perf.beginFrame(options.label+'-'+i,{kernelMode:options.kernelMode});
        await perf.measureGpuPass('ordinary-renderer',async scope=>{
          const observer=observeQueue(p.queue,scope,encoders.labels,32),resources=Accounting.observeResources(p.device);
          try{const ordinary=await frame();if(ordinary)result.ordinaryFrames.push(ordinary);}
          finally{resources.restore();observer.restore();observer.report.resources=resources.report;result.coverage.push(observer.report);}
        },{coverage:'every production GPUQueue.submit from actual ordinary frozen RenderScene through completed production presenter frame'});
        await perf.endFrame();assertOrdinaryScene();
      }
      await perf.flush();
      const diagnostics=perf.diagnostics();result.rawFrames=diagnostics.frames;result.timestampDiagnostics=diagnostics.gpuTiming;result.metricSemantics=diagnostics.gpuTiming.metricSemantics;
      if(result.rawFrames.length!==options.samples||result.coverage.some(r=>!r.restored||!r.resources?.restored||r.unmeasuredSubmissions||!r.submissions))throw new Error('complete bounded submission coverage required');
      const passes=result.rawFrames.map(f=>f.passes[0]);
      if(passes.some((p,i)=>!p||!Number.isFinite(p.commandGpuMs)||p.commandGpuMs<=0||!Number.isFinite(p.queueSpanGpuMs)||p.queueSpanGpuMs<=0||p.commandSpans.length!==result.coverage[i].submissions))throw new Error('missing or invalid GPU timestamp readback');
      result.commandGpuMs=passes.map(p=>p.commandGpuMs);result.queueSpanGpuMs=passes.map(p=>p.queueSpanGpuMs);
      result.statistics={commandGpu:stats(result.commandGpuMs),queueSpanGpu:stats(result.queueSpanGpuMs),callbackWall:stats(passes.map(p=>p.cpuCallbackMs))};
      if(options.frameBoundary==='ordinary'){
        if(result.ordinaryFrames.length!==options.samples)throw new Error('every retained frame requires original Game.render boundaries');
        result.ordinaryStatistics=Object.fromEntries(['completeFrameWallMs','renderCallWallMs','nativeDrainWallMs','cpuScenePrepMs','cpuSceneSubmitMs','cpuSynchronousTotalMs','lastHostCompletionWaitMs'].map(key=>[key,stats(result.ordinaryFrames.map(row=>row[key]))]));
      }
      const byLabel={};for(const pass of passes)for(const span of pass.commandSpans){const key=span.metadata.labels.join(' + ');(byLabel[key]||(byLabel[key]=[])).push(span.gpuMs);}
      result.commandBreakdown=Object.fromEntries(Object.entries(byLabel).map(([label,values])=>[label,stats(values)]));
      result.sceneFingerprintAfter=await fingerprint();
      if(result.sceneFingerprintBefore!==result.sceneFingerprintAfter)throw new Error('fixed ordinary RenderScene changed while measuring');
      capture.assertHeld('timing completed');
      result.world=await worldHash(p);
      const bloom=await p.bloom.readback();result.darkBloom={sha256:await sha(new Uint8Array(bloom.buffer,bloom.byteOffset,bloom.byteLength)),pixels:bloom.length,kernelMode:p.bloom.diagnostics().kernelMode};
      result.frameAccounting={warmup:options.warmup,retained:options.samples,completedDelta:p.completedFrames-initialFrames,droppedDelta:p.droppedFrames-initialDrops};
      if(result.frameAccounting.completedDelta!==options.warmup+options.samples)throw new Error('extra/missing production frame');
      result.ok=true;
    }catch(error){result.errors.push(String(error?.stack||error));}
    finally{
      if(encoders&&!encoders.restore()){result.errors.push('command encoder observer ownership changed');result.ok=false;}
      if(perf)try{await perf.close();}catch(error){result.errors.push('timestamp cleanup: '+String(error));result.ok=false;}
      result.durationWallMs=performance.now()-started;
    }
    result.boundary=(options.frameBoundary==='ordinary'?'Original Game.render and normal RenderScene bridge included; complete host frame through original native drain and CPU scene preparation retained separately. Simulation update, requestAnimationFrame pacing and display scanout excluded. ':'Exact scene captured from ordinary gameplay, replayed through presenter.consume; CPU scene preparation excluded. ')+'Genuine GPU timestamps on all production renderer commands. commandGpuMs sums atomic start/work/end submissions and excludes host gaps and separate queue uploads; upload call/source-byte counts are retained. queueSpanGpuMs includes all queued renderer work plus possible host-induced idle time between boundary markers. Callback wall time and readback latency are separate. Untimed HDR/residual copies validate matched output. Hosted software measurements cannot satisfy physical target admission.';
    return result;
  }
  return{SCHEMA,stats,replaceMethod,observeEncoders,observeQueue,sceneValue,worldHash,measureFrames};
});
