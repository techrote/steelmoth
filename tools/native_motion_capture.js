'use strict';

// Observation only: ordinary controls generate every state. Historical renderer
// replay receives those captured inputs; neither renderer updates the game.
(() => {
  const E=globalThis.SteelMothNativeEffectCapture;
  if(!E)throw new Error('Load the existing ordinary effect observer first');
  const ALL=Object.freeze({gtao:'Medium',ssgi:'Medium',atmosphere:'Medium',waterLighting:true,
    foliageLighting:true,shadowEdges:'Detail',presentationGrade:'Night'});
  const clone=value=>structuredClone(value);
  async function installReference(bundle){
    if(bundle?.schema!=='steelmoth-exact-renderer-reference/v1'||bundle.commit!=='a95b3a9932ddfdbb6566e7423fde7565fcfb6c5a')throw new Error('Unexpected frozen renderer reference');
    const namespace={document,performance,GPUBufferUsage,GPUTextureUsage,GPUMapMode,GPUShaderStage,RelayFoliageFX:globalThis.RelayFoliageFX};
    for(const name of Object.getOwnPropertyNames(globalThis))if(name.startsWith('SteelMoth'))namespace[name]=globalThis[name];
    for(const item of bundle.modules){
      // Each source is exact git-show output with independently recorded hashes.
      // A private root prevents replacement of any live application module.
      if(await E.digest(new TextEncoder().encode(item.source))!==item.sha256)throw new Error('Historical source hash mismatch: '+item.path);
      new Function('globalThis','module',item.source+'\n//# sourceURL=reference-a95/'+item.path)(namespace,undefined);
      if(!namespace[item.exportName])throw new Error('Historical module export missing: '+item.path);
    }
    return namespace;
  }
  class NativeMotionCapture{
    constructor(campaign){
      this.c=campaign;this.p=campaign.runtime.presenter;this.fx=globalThis.steelMothWebGPUEffectsRuntime;
      this.options=this.fx.settings();this.frames=[];this.reference=null;this.referenceFaults=[];
      this.report={schema:'steelmoth-native-moving-comparison/v1',ok:false,states:[],pairs:[],
        physicalAcceptance:false,performanceAcceptance:false,visualAcceptance:false,
        boundary:'Sampled candidate motion captures use the original game update/render and actual input. Travel renders every 120 simulation steps; the near-contact departure sequence presents every six steps (100 ms of simulated time). This is sampled temporal behavior, not real-time display pacing. Historical/current pairs replay the identical recorded RenderScene, authored resources, clock, lights, camera, quality and options; three equal completed frames follow explicit history invalidation for each pair. Pair replays are image comparisons, not continuous temporal or performance measurements.'};
    }
    checkHeld(){
      this.c.healthy('motion observer');
      if(this.c.runtime.presenter!==this.p||this.p.closed)throw new Error('Live candidate presenter changed');
      if(this.held&&E.stable(this.c.progress())!==this.held)throw new Error('Simulation moved during matched replay');
      if(this.graphics&&E.stable(this.c.game.graphics)!==this.graphics)throw new Error('Authored graphics changed');
    }
    aim(target){
      const g=this.c.game,r=g.canvas.getBoundingClientRect();
      g.canvas.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:r.left+target[0]/640*r.width,clientY:r.top+target[1]/360*r.height,pointerId:1,pointerType:'mouse'}));
      this.c.report.inputEvents++;
    }
    targets(){
      const g=this.c.game,result=[],water=g.renderer.webgpuPresentationSources?.waterMask,
        playerSource=g.foliageInteractionSources().find(source=>source.id==='player');
      if(!playerSource)throw new Error('Original player foliage source unavailable');
      this.footOffset=playerSource.y-g.y;this.actorRadius=playerSource.radius;
      if(water){
        const bytes=water.getContext('2d').getImageData(0,0,water.width,water.height).data,candidates=[];
        for(let y=1;y<18;y++)for(let x=1;x<39;x++){
          const point=g.room.center([x,y]),i=(Math.floor(point[1])*water.width+Math.floor(point[0]))*4;
          if(bytes[i+3]>20&&bytes[i]>20&&g.room.centerClear([x,y],2.4))candidates.push(point);
        }
        candidates.sort((a,b)=>Math.hypot(a[0]-g.x,a[1]-g.y)-Math.hypot(b[0]-g.x,b[1]-g.y));
        for(const point of candidates)try{this.c.route(point,3);result.push({kind:'authored-water',point,radius:3});break}catch(_error){}
      }
      const leaves=(g.renderScene.frame.foliage?.instances||[]).slice();
      const macro=item=>globalThis.SteelMothWebGPUFoliage.classificationFor(item).macroEligible;
      leaves.sort((a,b)=>(Number(macro(b))-Number(macro(a)))||Math.hypot(a.x-g.x,a.rootY-g.y)-Math.hypot(b.x-g.x,b.rootY-g.y));
      for(const item of leaves){
        // Aim near the original actor's foot-source offset, leaving a real
        // lateral offset. Reachability still comes from the game's collision map.
        let chosen=null;
        for(const side of [-8,8])try{
          const desired=[item.x+side,item.rootY-this.footOffset],path=this.c.route(desired,12),point=path[path.length-1];
          const distance=Math.hypot(point[0]-item.x,point[1]+this.footOffset-item.rootY);
          if(distance<this.actorRadius&&Math.abs(point[0]-item.x)>1){chosen={kind:'authored-foliage',point,radius:3,
            root:[item.x,item.rootY],name:item.name,category:item.category,macroEligible:macro(item),plannedFootDistance:distance};break;}
        }catch(_error){}
        if(chosen){result.push(chosen);break;}
      }
      if(!result.length)throw new Error('No reachable authored material for moving capture');
      this.report.targets=clone(result);return result;
    }
    async record(label){
      await this.c.render('continuous motion '+label);this.checkHeld();
      const scene=clone(this.c.game.renderScene),foliage=scene.frame.foliage,water=scene.frame.water;
      const item={index:this.frames.length,label,sceneSha256:await E.digest(scene),progress:clone(this.c.progress()),
        logicalTimeMs:scene.frame.timeMs,simulationSteps:this.c.report.simulationSteps,
        extent:[this.p.width,this.p.height],options:this.fx.settings(),diagnostics:this.p.diagnostics(),
        waterSourceCount:water?.ripples?.length||0,foliageSourceCount:foliage?.sources?.length||0,
        foliageMaximumPackedBend:0,foliageTargets:[]};
      if(this.p.foliage?.count){
        const raw=await this.p.foliage.readback(),view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
        for(let i=0;i<this.p.foliage.count;i++)item.foliageMaximumPackedBend=Math.max(item.foliageMaximumPackedBend,Math.abs(view.getFloat32(i*48+40,true)));
        for(const target of this.report.targets||[])if(target.root){
          const i=foliage.instances.findIndex(leaf=>leaf.x===target.root[0]&&leaf.rootY===target.root[1]);
          const sources=foliage.sources||[];
          item.foliageTargets.push({name:target.name,root:target.root,index:i,
            bend:i>=0?view.getFloat32(i*48+40,true):null,
            actorOnlyBendReference:i>=0?globalThis.SteelMothWebGPUFoliage.interactionBend(foliage.instances[i],sources,{...scene.settings,foliageQuality:foliage.quality}):null,
            nearestActorSourceDistance:sources.length?Math.min(...sources.map(s=>Math.hypot(s.x-target.root[0],s.y-target.root[1]))):null});
        }
      }
      this.frames.push({scene,item});this.report.states.push(item);return clone(item);
    }
    async begin(){
      await this.c.idle('motion begin');this.fx.setOptions(ALL,{persist:false,source:'ordinary-motion-observer'});
      await this.c.steps(60);await this.c.render('stationary motion source');
      return this.targets();
    }
    async approach(index){
      const target=this.report.targets[index];if(!target)throw new Error('Unknown authored target');
      this.aim(target.root||target.point);await this.c.walk(target.point,target.radius,target.kind);return this.record('moving-'+target.kind);
    }
    beginDeparture(index){
      const target=this.report.targets[index],g=this.c.game,candidates=[];
      for(let y=1;y<18;y++)for(let x=1;x<39;x++){
        const point=g.room.center([x,y]),d=Math.hypot(point[0]-target.root[0],point[1]+this.footOffset-target.root[1]);
        if(d>=52&&d<=90&&g.room.centerClear([x,y],2.4))candidates.push(point);
      }
      candidates.sort((a,b)=>Math.hypot(a[0]-g.x,a[1]-g.y)-Math.hypot(b[0]-g.x,b[1]-g.y));
      for(const point of candidates)try{const path=this.c.route(point,3);this.departure={point,path,cursor:0};return clone(this.departure)}catch(_error){}
      throw new Error('No collision-clear departure from authored foliage');
    }
    async departStep(index){
      const d=this.departure,g=this.c.game;if(!d)throw new Error('Departure route missing');
      for(let step=0;step<6;step++){
        while(d.cursor<d.path.length&&Math.hypot(g.x-d.path[d.cursor][0],g.y-d.path[d.cursor][1])<1.35)d.cursor++;
        const point=d.path[d.cursor];if(!point){await this.c.steps(1);continue;}
        const dx=point[0]-g.x,dy=point[1]-g.y,keys=[];
        if(Math.abs(dx)>.65)keys.push(dx<0?'a':'d');if(Math.abs(dy)>.65)keys.push(dy<0?'w':'s');
        await this.c.steps(1,keys);
      }
      this.c.keys();return this.record('foliage-departure-'+index);
    }
    async depart(){await this.c.walk(this.departure.point,3,'leave actual foliage contact');return this.record('foliage-contact-departed')}
    async recover(steps,label){await this.c.steps(steps);return this.record(label)}
    async turn(){
      const g=this.c.game;this.aim([Math.max(0,Math.min(640,g.x-120)),Math.max(0,g.y-14)]);
      await this.c.steps(1);return this.record('flashlight-turn');
    }
    async prepareReference(bundle){
      await this.c.idle('reference preparation');this.c.keys();this.held=E.stable(this.c.progress());this.graphics=E.stable(this.c.game.graphics);
      const liveModule=globalThis.SteelMothWebGPUScenePresenter;
      this.referenceRoot=await installReference(bundle);this.referenceOptions={...ALL};
      if(globalThis.SteelMothWebGPUScenePresenter!==liveModule)throw new Error('Historical loader changed live renderer');
      this.referenceRoot.steelMothWebGPUQualityRuntime=globalThis.steelMothWebGPUQualityRuntime;
      this.referenceRoot.steelMothBackendRuntime={_generation:this.c.runtime._generation};
      this.referenceRoot.steelMothWebGPUEffectsRuntime={settings:()=>clone(this.referenceOptions)};
      const g=this.c.game;
      // The baseline's old live-water read is supplied the exact captured water
      // record. The real game's event collection and simulation are untouched.
      this.referenceGame=Object.assign(Object.create(Object.getPrototypeOf(g)),g,{renderer:{...g.renderer,
        surfaceFX:{...g.renderer.surfaceFX,water:{...g.renderer.surfaceFX?.water,sources:{items:[]}}}}});
      this.reference=new this.referenceRoot.SteelMothWebGPUScenePresenter.WebGPUScenePresenter({root:this.referenceRoot,
        game:this.referenceGame,manager:this.c.runtime.manager,onFailure:error=>this.referenceFaults.push(String(error?.stack||error))});
      await this.reference.initialize();this.reference.canvas.id='webgpuReferencePresentation';this.reference.canvas.style.display='none';
      this.report.reference={...bundle,modules:bundle.modules.map(({source,...identity})=>identity)};
      this.report.sharedDevice=true;this.report.referenceRuntimeBoundary='Historical renderer resources are isolated, submitted sequentially, and retired without closing the live game device. Ordinary current-game startup/campaign qualification is independent.';
      this.checkHeld();return this.report.reference;
    }
    async replay(index,variant){
      this.checkHeld();const value=this.frames[index];if(!value)throw new Error('Unknown captured frame');
      if(!['reference','candidate'].includes(variant))throw new Error('Unknown renderer variant');
      const p=variant==='reference'?this.reference:this.p;if(!p?.ready)throw new Error('Replay renderer not ready');
      const scene=value.scene;if(await E.digest(scene)!==value.item.sceneSha256)throw new Error('Captured scene changed');
      if(variant==='reference')this.referenceGame.renderer.surfaceFX.water.sources.items=clone(scene.frame.water?.ripples||[]);
      else this.fx.setOptions(ALL,{persist:false,source:'matched-renderer-observer'});
      this.p.canvas.style.display=variant==='candidate'?'block':'none';this.reference.canvas.style.display=variant==='reference'?'block':'none';
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      p.effects.invalidate('matched-reference-candidate');p.bloomTemporal.invalidate('matched-reference-candidate');
      const before=p.completedFrames;
      for(let sample=0;sample<3;sample++){
        if(!p.consume(scene))throw new Error('Captured scene refused');
        const deadline=performance.now()+this.c.options.frameTimeoutMs;
        while(p.rendering||p.pending||p.waitingForGPU){
          this.checkHeld();if(this.referenceFaults.length||!p.ready)throw new Error('Historical renderer failed: '+this.referenceFaults.join('\n'));
          if(performance.now()>deadline)throw new Error('Matched replay completion deadline');
          await new Promise(resolve=>setTimeout(resolve,10));
        }
      }
      if(p.completedFrames!==before+3)throw new Error('Paired replay must complete exactly three frames');
      if(await E.digest(scene)!==value.item.sceneSha256)throw new Error('Replay mutated captured scene');
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const result={index,label:value.item.label,variant,sceneSha256:value.item.sceneSha256,
        options:clone(ALL),extent:[p.width,p.height],quality:p.diagnostics().quality,completedFrames:3,
        diagnostics:p.diagnostics(),capturedProgress:value.item.progress};
      this.report.pairs.push(result);this.checkHeld();return result;
    }
    async finish(){
      if(this.reference){this.reference.close();this.report.referenceRetired=this.reference.closed&&!this.reference.canvas&&!document.querySelector('#webgpuReferencePresentation');}
      this.p.canvas.style.display='block';this.held=null;this.fx.setOptions(this.options,{persist:false,source:'motion-observer-restore'});
      await this.c.render('restore ordinary game after historical replay');this.checkHeld();
      this.report.controlsRestored=E.stable(this.fx.settings())===E.stable(this.options);
      this.report.ok=this.report.referenceRetired&&this.report.controlsRestored&&this.report.states.length>=5&&this.report.pairs.length===this.report.states.length*2;
      this.report.referenceFaults=[...this.referenceFaults];return this.report;
    }
  }
  globalThis.SteelMothNativeMotionCapture={NativeMotionCapture,installReference,options:ALL};
})();
