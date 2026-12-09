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
  function waterCoverageReference(rgba,field,width,height) {
    const count=width*height;
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||
       !rgba||rgba.length!==count*4||!field||field.length!==count*4)
      throw new Error('water coverage requires complete logical RGBA canvas and shore-field pixels');
    const sourceMask=new Uint8Array(count),fieldMask=new Uint8Array(count);
    let sourcePixels=0,fieldPixels=0,mismatches=0,nonBinaryPixels=0;
    const sourceBounds=[width,height,0,0],fieldBounds=[width,height,0,0],firstMismatches=[];
    const include=(bounds,x,y)=>{bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);bounds[2]=Math.max(bounds[2],x+1);bounds[3]=Math.max(bounds[3],y+1);};
    for(let i=0;i<count;i++){
      // The established WebGL2 ShoreField reads these two canvas channels.
      const expected=rgba[i*4+3]>20&&rgba[i*4]>20,actual=field[i*4]>0,x=i%width,y=Math.floor(i/width);
      sourceMask[i]=expected?1:0;fieldMask[i]=actual?1:0;
      if(expected){sourcePixels++;include(sourceBounds,x,y);}
      if(actual){fieldPixels++;include(fieldBounds,x,y);}
      if(field[i*4]!==0&&field[i*4]!==255)nonBinaryPixels++;
      if(expected!==actual){mismatches++;if(firstMismatches.length<8)firstMismatches.push({x,y,expected,actual});}
    }
    return{sourceMask,fieldMask,summary:{logicalExtent:[width,height],sourcePixels,fieldPixels,mismatches,nonBinaryPixels,
      sourceBounds:sourcePixels?sourceBounds:null,fieldBounds:fieldPixels?fieldBounds:null,firstMismatches}};
  }
  function waterOutputCoverage(bytes,width,height,sourceMask,maskWidth,maskHeight) {
    if(!bytes||bytes.byteLength!==width*height*8||sourceMask?.length!==maskWidth*maskHeight)
      throw new Error('water output coverage requires tightly packed RGBA16F and logical mask pixels');
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),xMap=[],yMap=[];
    function mapping(pixel,size,logical){
      const exact=pixel/size*logical,rounded=Math.fround(Math.fround(pixel/size)*logical);
      const primary=Math.max(0,Math.min(logical-1,Math.floor(rounded)));
      // textureLoad has no bilinear footprint. Only a float32 texel-boundary
      // ambiguity is admitted: four relative float32 epsilons, at most adjacent.
      const epsilon=Math.max(Math.pow(2,-149),Math.abs(exact)*Math.pow(2,-21));
      const lo=Math.max(0,Math.min(logical-1,Math.floor(exact-epsilon)));
      const hi=Math.max(0,Math.min(logical-1,Math.floor(exact+epsilon)));
      return{primary,alternates:[...new Set([primary,lo,hi])]};
    }
    for(let x=0;x<width;x++)xMap.push(mapping(x,width,maskWidth));
    for(let y=0;y<height;y++)yMap.push(mapping(y,height,maskHeight));
    let expectedPixels=0,visiblePixels=0,outsideMaskPixels=0,boundaryRoundoffPixels=0,nonfiniteComponents=0,negativeAlphaPixels=0;
    const visibleBounds=[width,height,0,0];
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const pixel=y*width+x,expected=sourceMask[yMap[y].primary*maskWidth+xMap[x].primary]!==0;
      if(expected)expectedPixels++;
      for(let k=0;k<4;k++)if((view.getUint16(pixel*8+k*2,true)&0x7c00)===0x7c00)nonfiniteComponents++;
      const alpha=view.getUint16(pixel*8+6,true);
      if((alpha&0x7fff)===0)continue;
      if(alpha&0x8000){negativeAlphaPixels++;continue;}
      visiblePixels++;visibleBounds[0]=Math.min(visibleBounds[0],x);visibleBounds[1]=Math.min(visibleBounds[1],y);
      visibleBounds[2]=Math.max(visibleBounds[2],x+1);visibleBounds[3]=Math.max(visibleBounds[3],y+1);
      if(!expected){
        const boundarySupported=yMap[y].alternates.some(my=>xMap[x].alternates.some(mx=>sourceMask[my*maskWidth+mx]!==0));
        if(boundarySupported)boundaryRoundoffPixels++;else outsideMaskPixels++;
      }
    }
    return{nativeExtent:[width,height],expectedPixels,visiblePixels,outsideMaskPixels,boundaryRoundoffPixels,
      nonfiniteComponents,negativeAlphaPixels,visibleBounds:visiblePixels?visibleBounds:null,
      sampling:'nearest integer textureLoad; float32 native pixel/output extent times logical field extent',
      edgePolicy:'No bilinear padding. Only adjacent texels within four relative float32 epsilons of an exact texel boundary are admitted and counted separately.'};
  }
  async function captureFoliageReceiverEvidence(p,{limit=16,scene=p.game.renderScene}={}) {
    const F=globalThis.SteelMothWebGPUFoliage,FW=globalThis.SteelMothWebGPUForwardLighting,P=globalThis.SteelMothWebGPUScenePresenter;
    const gi=p.effects?.ssgi,foliage=p.foliage,gb=p.gb,frame=p.lastFoliageFrame;
    if(!F||!FW||!P?.scaleFoliageInstances||!gi?.valid||!foliage?.valid||foliage.lastSnapshot?.advancedLighting!==true||foliage.lastSnapshot?.inputs?.incidentDiffuse!==true)throw new Error('Foliage receiver evidence requires current advanced production outputs');
    const count=foliage.count,authored=frame?.instances?.slice(0,count),scale=p.nativeUnits?.scale;
    if(!scale||!authored||count!==Math.min(F.MAX_INSTANCES,frame.instances.length)||authored.length!==count)throw new Error('Foliage receiver inputs do not match the actual consumed snapshot');
    const stamp=()=>({submitted:p.submittedFrames,completed:p.completedFrames,waitingForGPU:p.waitingForGPU,giUpdate:gi.updateCount,giGeneration:gi.generation,giInvalidation:gi.invalidationCount,foliageGeneration:foliage.generation,foliageInvalidation:foliage.invalidationCount,ownership:gb.ownershipRenderCount});
    const before=stamp();if(before.waitingForGPU||before.submitted!==before.completed)throw new Error('Receiver readback requires a completed idle native frame');
    FW.assertFresh(foliage._lastCapture);
    const bytes=await foliage.readback(),records=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if(bytes.byteLength!==Math.max(1,count)*F.OUTPUT_STRIDE)throw new Error('Unexpected foliage output readback extent');
    const indirect=await gi.readback('indirect'),rejection=await gi.readback('rejection');
    if(indirect.width!==Math.ceil(p.width/4)||indirect.height!==Math.ceil(p.height/4)||rejection.width!==indirect.width||rejection.height!==indirect.height||indirect.data.length!==indirect.width*indirect.height*4||rejection.data.length!==indirect.data.length)throw new Error('Unexpected incident/rejection readback extent');
    const policy=FW.normalizeOptions(F.normalizeSettings({...scene.settings,worldScale:scale.uniform,advancedLighting:true}));
    const eligible=authored.map((instance,index)=>({instance,index})).filter(q=>F.classificationFor(q.instance).macroEligible);
    const selected=eligible.slice(0,Math.min(16,Math.max(0,limit|0))),pixels=new Map(),rows=[];
    const read=async(x,y)=>{const key=x+','+y;if(!pixels.has(key))pixels.set(key,await gb.readPixel(x,y));return pixels.get(key);};
    const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
    for(const {instance,index} of selected) {
      const scaled=P.scaleFoliageInstances([instance],scale)[0];
      const packed=F.packInstances([scaled]),pf=new Float32Array(packed.buffer,packed.byteOffset,packed.byteLength/4),pu=new Uint32Array(packed.buffer,packed.byteOffset,packed.byteLength/4),o=index*F.OUTPUT_STRIDE;
      const x=clamp(Math.round(pf[0]),0,p.width-1),y=clamp(Math.round(pf[1]),0,p.height-1);
      const cx=Math.min(Math.floor(x/4)*4+2,p.width-1),cy=Math.min(Math.floor(y/4)*4+2,p.height-1);
      const native=await read(x,y),representative=await read(cx,cy),qx=Math.min(Math.floor(x/4),indirect.width-1),qy=Math.min(Math.floor(y/4),indirect.height-1),qo=(qy*indirect.width+qx)*4;
      const current={object:native.objectId,depth:native.depth,normal:native.g1.slice(0,3)},sample={object:representative.objectId,depth:representative.depth,normal:representative.g1.slice(0,3)};
      const support=FW.supportReason(current,sample,policy),incident=Array.from(indirect.data.slice(qo,qo+4)),reason=Array.from(rejection.data.slice(qo,qo+4));
      const color=[0,4,8,12].map(k=>records.getFloat32(o+k,true)),state=[16,20,24,28].map(k=>records.getFloat32(o+k,true)),flags=records.getUint32(o+32,true),front=records.getFloat32(o+44,true);
      if((flags&F.CLASS_FLAGS.macro)===0||flags!==pu[16]||records.getUint32(o+36,true)!==pu[17]||front!==pf[9])throw new Error('Actual foliage output does not match the selected macro receiver');
      const worldZ=clamp(pf[3]*.18/scale.uniform,0,64),surfaceVisible=front>=.5||FW.surfaceVisible(y,native.depth,{worldZ,layer:pf[19],bias:pf[10]},scale.uniform);
      const own=Array.from(pf.slice(12,15)),predicted=surfaceVisible?FW.diffuseReference(incident,own,state[2],policy,support):[0,0,0];
      rows.push({index,name:instance.name,category:instance.category,authoredRoot:[instance.x,instance.rootY],authoredHeight:instance.h,packedRoot:[pf[0],pf[1]],rootAtHalfPixel:[pf[0],pf[1]].some(v=>v-Math.floor(v)===.5),nativePixel:[x,y],representativePixel:[cx,cy],quarterPixel:[qx,qy],native:current,representative:sample,cpuSupportReason:support,ssgiRejection:reason,incidentRGBA:incident,cpuSurfaceVisible:surfaceVisible,frontBlend:front,ownDiffuse:own,actualOutput:{color,state,classFlags:flags,categoryId:records.getUint32(o+36,true),bend:records.getFloat32(o+40,true)},cpuPredictedIndirect:predicted,colourMinusRecordedDirectReference:color.slice(0,3).map((v,k)=>v-Math.fround(own[k]*state[0]))});
    }
    FW.assertFresh(foliage._lastCapture);const after=stamp();
    if(p.lastFoliageFrame!==frame||p.effects?.ssgi!==gi||p.foliage!==foliage||p.gb!==gb||JSON.stringify(before)!==JSON.stringify(after))throw new Error('Production frame changed during receiver readback');
    return{schema:'steelmoth-native-foliage-receiver-evidence/v1',count,eligibleCount:eligible.length,inspectedCount:rows.length,truncated:eligible.length>rows.length,consumedFrame:{timeSeconds:frame.timeSeconds,sceneTimeSeconds:(scene.frame?.timeMs||0)/1000,descriptorSignature:frame.descriptorSignature,descriptorKey:frame.descriptorKey,quality:frame.quality,roomId:frame.roomId,source:frame.source},policy,sourceBefore:before,sourceAfter:after,rows,boundary:'Untimed readback of actual production foliage, ownership and incident outputs. CPU support/diffuse predictions are labeled references; no debug rerender, private ownership, geometry change or manufactured contribution. The numerical colour residual is not a separately rendered GI-only pass.'};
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
        logicalExtent:[...this.frozenScene.frame.logicalSize],foliageFrameSha256:await digest(this.frozenScene.frame.foliage),
        foliageFrame:this.frozenScene.frame.foliage?{source:this.frozenScene.frame.foliage.source,roomId:this.frozenScene.frame.foliage.roomId,
          descriptorSignature:this.frozenScene.frame.foliage.descriptorSignature,descriptorKey:this.frozenScene.frame.foliage.descriptorKey,
          quality:this.frozenScene.frame.foliage.quality,timeSeconds:this.frozenScene.frame.foliage.timeSeconds,
          count:this.frozenScene.frame.foliage.instances.length}:null,
        logicalTimeMs:this.frozenScene.frame.timeMs,room:this.frozenScene.frame.roomId,
        progress:structuredClone(c.progress()),authoredSettings:structuredClone(c.game.graphics)};
      this.stage('initialize:input-hashed');p.effects.invalidate('ordinary-matched-capture-initial');p.bloomTemporal.invalidate('ordinary-matched-capture-initial');
      await this.frame('frozen grade source 1');await this.frame('frozen grade source 2');await this.frame('frozen grade source 3');
      this.report.identity.waterCoverage=await this.waterCoverage('frozen ordinary source');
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
    async waterCoverage(label) {
      const c=this.campaign,p=this.presenter,water=p.water,room=String(this.frozenScene.frame.roomId);
      const canvas=c.game.renderer.webgpuPresentationSources?.waterMask;
      if(!canvas||!water?.fieldCpu||!water.valid)throw new Error(label+': actual water canvas/producer unavailable');
      this.assertHeld(label+': water readback start');
      const texture=water.outputTexture();
      const stamp=()=>({presenter:c.runtime?.presenter,device:p.device,queue:p.queue,water:p.water,
        completed:p.completedFrames,submitted:p.submittedFrames,rendering:p.rendering,waiting:p.waitingForGPU,
        width:p.width,height:p.height,closed:p.closed,waterClosed:water._closed,valid:water.valid,
        lifecycle:water._lifecycle,deviceEpoch:water._deviceEpoch,invalidation:water.invalidationCount,
        registry:water.registry,registryGeneration:water.registry?.generation,
        fieldTexture:water.fieldTexture,fieldCpu:water.fieldCpu,fieldRoom:water.fieldRoomId,
        fieldWidth:water.fieldWidth,fieldHeight:water.fieldHeight,fieldRevision:water.fieldRevision,
        fieldUploads:water.fieldUploadCount,renders:water.renderCount,output:water.outputTexture(),
        canvas:c.game.renderer.webgpuPresentationSources?.waterMask,
        canvasWidth:canvas.width,canvasHeight:canvas.height,
        sourceRevision:c.game.renderer.webgpuPresentationSources?.waterRevision});
      const before=stamp();
      if(before.rendering||before.waiting||!Number.isInteger(before.completed)||before.completed<1||before.completed!==before.submitted)
        throw new Error(label+': water readback requires a completed idle native frame');
      const unchanged=phase=>{this.assertHeld(label+': '+phase);const after=stamp();
        if(Object.keys(before).some(k=>before[k]!==after[k]))throw new Error(label+': production water/frame changed during '+phase);};
      const width=canvas.width,height=canvas.height,image=canvas.getContext('2d').getImageData(0,0,width,height);
      if(water.fieldWidth!==width||water.fieldHeight!==height||water.fieldRoomId!==room)
        throw new Error(label+': water field extent or room identity changed');
      const reference=waterCoverageReference(image.data,water.fieldCpu,width,height);
      const evidence={schema:'steelmoth-native-water-coverage/v1',label,room,fieldRoomId:water.fieldRoomId,
        fieldRevision:water.fieldRevision,fieldUploadCount:water.fieldUploadCount,renderCount:water.renderCount,
        ...reference.summary,sourceMaskSha256:await digest(reference.sourceMask),fieldMaskSha256:await digest(reference.fieldMask),
        sourceRGBASha256:await digest(new Uint8Array(image.data.buffer,image.data.byteOffset,image.data.byteLength)),
        lifecycle:{completedFrames:before.completed,submittedFrames:before.submitted,
          producerLifecycle:before.lifecycle,invalidationCount:before.invalidation,unchanged:false},
        boundary:'Untimed actual retained canvas, production shore-field bytes and production water output. No scene, radiance, shader mode or texture usage changes.'};
      this.report.waterChecks??=[];this.report.waterChecks.push(evidence);
      unchanged('water field hash');
      if(evidence.mismatches||evidence.nonBinaryPixels||evidence.sourceMaskSha256!==evidence.fieldMaskSha256)
        throw new Error(label+': native water field does not match retained authored canvas: '+JSON.stringify(evidence));
      if(room==='wet_relay'&&evidence.sourcePixels===0)throw new Error(label+': authored Wet Relay water is absent');
      const rowBytes=p.width*8,bytesPerRow=Math.ceil(rowBytes/256)*256;
      if(texture.format!=='rgba16float'||texture.width!==p.width||texture.height!==p.height)
        throw new Error(label+': actual production water output format/extent changed');
      const buffer=p.device.createBuffer({label:'observer:actual-water-output',size:bytesPerRow*p.height,
        usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      let pixels;
      this.stage('water:'+label+':output-readback');
      try{
        const encoder=p.device.createCommandEncoder({label:'observer:actual-water-output-readback'});
        encoder.copyTextureToBuffer({texture},{buffer,bytesPerRow,rowsPerImage:p.height},{width:p.width,height:p.height});
        p.queue.submit([encoder.finish()]);await buffer.mapAsync(GPUMapMode.READ);
        unchanged('water output mapping');
        const mapped=new Uint8Array(buffer.getMappedRange());pixels=new Uint8Array(rowBytes*p.height);
        for(let y=0;y<p.height;y++)pixels.set(mapped.subarray(y*bytesPerRow,y*bytesPerRow+rowBytes),y*rowBytes);
        buffer.unmap();
      }finally{buffer.destroy();}
      evidence.output=waterOutputCoverage(pixels,p.width,p.height,reference.sourceMask,width,height);
      evidence.output.sha256=await digest(pixels);
      unchanged('water output hash');evidence.lifecycle.unchanged=true;
      if(evidence.output.outsideMaskPixels||evidence.output.nonfiniteComponents||evidence.output.negativeAlphaPixels)
        throw new Error(label+': production water output leaks outside its authored mask or is invalid: '+JSON.stringify(evidence.output));
      if(room==='wet_relay'&&evidence.output.visiblePixels===0)
        throw new Error(label+': real Wet Relay water output is fully transparent');
      this.assertHeld(label+': water coverage completed');return evidence;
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
      const waterCoverage=await this.waterCoverage('case:'+name);
      const foliageReceiverEvidence=name==='ssgi-foliage'?await captureFoliageReceiverEvidence(p,{scene:this.frozenScene}):null;
      const foliageFrameSha256=await digest(p.lastFoliageFrame);
      if(foliageFrameSha256!==this.report.identity.foliageFrameSha256)throw new Error(name+': native foliage differs from captured gameplay snapshot');
      const item={name,kind:'full-production-presenter-frozen-ordinary-scene',options:actual,
        optionsSha256:await digest(actual),sceneSha256:this.report.identity.sceneSha256,
        gameplaySha256:this.report.identity.gameplaySha256,graphicsSha256:this.report.identity.graphicsSha256,
        extent:[p.width,p.height],quality:this.quality,completedFrames:p.completedFrames-before,
        temporalHistory:'Explicitly invalidated, then three completed frames; SSGI includes real prior direct-colour donors.',
        producerLifecycle,ssgiOpaqueInput,waterCoverage,foliageReceiverEvidence,foliageFrameSha256,diagnostics,settings:structuredClone(c.game.graphics)};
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
  const api={NativeEffectCapture,cases:CASES,canonical,stable,digest,waterCoverageReference,waterOutputCoverage,captureFoliageReceiverEvidence};
  globalThis.SteelMothNativeEffectCapture=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})();

