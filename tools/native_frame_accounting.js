'use strict';
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.SteelMothNativeFrameAccounting=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){
  const now=()=>root.performance.now();
  function replace(target,key,value){
    const descriptor=Object.getOwnPropertyDescriptor(target,key),original=target[key];
    Object.defineProperty(target,key,{configurable:true,writable:true,value});
    let done=false;
    return()=>{if(done)return true;if(target[key]!==value)return false;
      if(descriptor)Object.defineProperty(target,key,descriptor);else delete target[key];
      done=true;return target[key]===original;};
  }
  function normalizedScene(scene){
    // Sequence is delivery identity, not scene content. No time, animation,
    // foliage, material, light, geometry, or progression field is discarded.
    if(!scene?.frame||!Number.isSafeInteger(scene.frame.sequence))throw new Error('ordinary scene sequence required');
    const result={...scene,frame:{...scene.frame}};delete result.frame.sequence;return result;
  }
  function observeResources(device,{observerPrefix='NativeMatchedTiming'}={}){
    const methods=['createBuffer','createTexture','createBindGroup','createSampler','createCommandEncoder','createRenderPipeline','createComputePipeline','createRenderPipelineAsync','createComputePipelineAsync'];
    const report={calls:{},labels:{},synchronousCallWallMs:{},restored:false,
      boundary:'Production GPUDevice creation calls and synchronous host-call elapsed time. Pipeline promises are not awaited by this observer. Command encoder counts exclude timestamp instrumentation by its label prefix. These are calls, not driver allocations, GPU time, or pure JavaScript encoding cost.'};
    const undo=[];
    try{
      for(const method of methods){
        const original=device[method];if(typeof original!=='function')continue;
        report.calls[method]=0;report.synchronousCallWallMs[method]=0;
        undo.push(replace(device,method,function(...args){
          const label=String(args[0]?.label||'unlabelled').slice(0,240),count=this===device&&!label.startsWith(observerPrefix);
          const start=count?now():0;
          try{return original.apply(this,args);}
          finally{if(count){report.calls[method]++;report.synchronousCallWallMs[method]+=now()-start;
            const key=method+':'+label;report.labels[key]=(report.labels[key]||0)+1;}}
        }));
      }
    }catch(error){for(const restore of undo.reverse())restore();throw error;}
    return{report,restore(){report.restored=undo.reverse().map(restore=>restore()).every(Boolean);return report.restored;}};
  }
  async function ordinaryFrame({game,presenter,runtime,timeMs,timeoutMs=30000}={}){
    if(!game||!presenter||runtime?.presenter!==presenter||presenter.rendering||presenter.pending||presenter.waitingForGPU||presenter.closed||!presenter.ready)
      throw new Error('ordinary frame requires the ready idle native presenter');
    if(!Number.isFinite(timeMs)||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>240000)throw new Error('bounded ordinary frame time/deadline required');
    const before=presenter.completedFrames,submitted=presenter.submittedFrames,drops=presenter.droppedFrames;
    const originalDrain=presenter._drain,originalHooks=game.__smBenchmarkHooks,originalRender=game.render;
    if(typeof originalDrain!=='function'||typeof originalRender!=='function'||!Number.isSafeInteger(before)||!Number.isSafeInteger(submitted))throw new Error('original ordinary frame methods/counters required');
    let resolve,reject,timer,drains=0,hookCount=0,hook=null,finished=false,drainStart=null,drainEnd=null;
    const completion=new Promise((yes,no)=>{resolve=yes;reject=no;});
    // Register the rejection handler before calling synchronous product methods.
    const consumedCompletion=completion.then(value=>({value}),error=>({error}));
    const restores=[],record={schema:'steelmoth-ordinary-frame-boundary/v1',restored:false,completedDelta:0,submittedDelta:0,droppedDelta:0};
    let failure=null;
    try{
      restores.push(replace(presenter,'_drain',function(scene){
        drains++;if(drains!==1){reject(new Error('more than one drain entered an ordinary frame'));return originalDrain.call(this,scene);}
        drainStart=now();
        const pending=originalDrain.call(this,scene);
        Promise.resolve(pending).then(()=>{drainEnd=now();finished=true;resolve();},reject);
        return pending;
      }));
      restores.push(replace(game,'__smBenchmarkHooks',{onFrame(value){hookCount++;hook={...value};originalHooks?.onFrame?.(value);}}));
      timer=setTimeout(()=>reject(new Error('ordinary native frame completion deadline')),timeoutMs);
      const start=now();game.render(timeMs);record.renderCallWallMs=now()-start;
      if(drains!==1)throw new Error('ordinary Game.render did not enter exactly one native drain');
      const completed=await consumedCompletion;if(completed.error)throw completed.error;
      record.completeFrameWallMs=now()-start;
      record.nativeDrainWallMs=drainEnd-drainStart;
      record.completedDelta=presenter.completedFrames-before;record.submittedDelta=presenter.submittedFrames-submitted;record.droppedDelta=presenter.droppedFrames-drops;
      if(!finished||runtime.presenter!==presenter||runtime.presentationBackend!=='webgpu'||presenter.closed||!presenter.ready||presenter.rendering||presenter.pending||presenter.waitingForGPU||presenter.lastError||record.completedDelta!==1||record.submittedDelta!==1||record.droppedDelta!==0)
        throw new Error('ordinary native frame changed backend or failed exact completion');
      if(hookCount!==1||!hook||['cpuScenePrepMs','cpuSubmitMs','cpuTotalMs'].some(k=>!Number.isFinite(hook[k])||hook[k]<0)||Math.abs(hook.cpuScenePrepMs+hook.cpuSubmitMs-hook.cpuTotalMs)>1e-6)
        throw new Error('ordinary Game.render CPU boundary missing or inconsistent');
      record.cpuScenePrepMs=hook.cpuScenePrepMs;record.cpuSceneSubmitMs=hook.cpuSubmitMs;record.cpuSynchronousTotalMs=hook.cpuTotalMs;
      record.lastHostCompletionWaitMs=presenter.lastHostCompletionWaitMs;
      if(!Number.isFinite(record.lastHostCompletionWaitMs)||record.lastHostCompletionWaitMs<0)throw new Error('actual presenter completion-wait observation required');
      record.lightCount=hook.lightCount;record.casterCount=hook.casterCount;
      record.boundary='Host elapsed from original Game.render entry through the original native presenter drain completion. Includes scene construction, submission, asynchronous producer continuation and actual GPU completion notification; excludes simulation update, requestAnimationFrame pacing, compositor/display and timestamp readback. CPU preparation/submit come from original Game.render hooks; submit includes synchronous bridge and presenter work, not all command encoding. Completion wait is host latency, not GPU time.';
    }catch(error){failure=error;}
    finally{
      if(timer)clearTimeout(timer);
      record.restored=restores.reverse().map(restore=>restore()).every(Boolean);
    }
    if(!record.restored)throw new Error('ordinary frame observer ownership changed; foreign methods preserved');
    if(failure)throw failure;
    return record;
  }
  return{replace,normalizedScene,observeResources,ordinaryFrame};
});
