'use strict';
(function(root){
  async function runNativeAtmosphereGpuProbe(){
    const A=root.SteelMothWebGPUAtmosphere,G=root.SteelMothWebGPUGBuffer,H=root.SteelMothWebGPUDepthHierarchy;
    if(!root.navigator?.gpu)throw new Error('WebGPU unavailable');
    if(!A||!G||!H)throw new Error('Production atmosphere and G-buffer modules are required');
    const adapter=await navigator.gpu.requestAdapter({powerPreference:'low-power'});
    if(!adapter)throw new Error('WebGPU adapter unavailable');
    const device=await adapter.requestDevice(),errors=[],checks=[],textures=[];
    device.addEventListener?.('uncapturederror',e=>errors.push(String(e.error?.message||e.error)));
    const width=128,height=64,quarterWidth=32,quarterHeight=16;
    const texture=(label,format,usage,w=width,h=height)=>{const t=device.createTexture({label,size:[w,h],format,usage});textures.push(t);return t;};
    const readUsage=GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST;
    const depth=texture('atmosphere-fixture:shared-depth','rg32float',readUsage),objects=texture('atmosphere-fixture:shared-owner','r32uint',readUsage),macro=texture('atmosphere-fixture:canonical-macro','r8unorm',readUsage);
    const hierarchyLevels=H.levelDimensions(width,height).slice(1,A.MAX_HIERARCHY_LEVEL+1).map(level=>({...level,texture:texture('atmosphere-fixture:shared-level-'+level.level,'rg32float',readUsage,level.width,level.height)}));
    const target=texture('atmosphere-fixture:HDR-world','rgba16float',GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC);
    const producer=new A.WebGPUAtmosphere({device,width,height});
    const source={width,height,shadowLightId:'cone',light:{id:'cone',type:'cone',position:[8,32,22],radius:112,direction:[1,0],innerCos:.97,outerCos:.88,color:[1,.65,.3],intensity:2},depthRangeView:depth.createView(),depthLevelViews:[depth.createView(),...hierarchyLevels.map(level=>level.texture.createView())],objectView:objects.createView(),macroMaskView:macro.createView(),_stamps:[]};
    let depthData,ownerData,macroData;
    const reset=()=>{depthData=new Float32Array(width*height*2);ownerData=new Uint32Array(width*height);macroData=new Uint8Array(width*height);for(let i=0;i<width*height;i++)depthData[i*2]=1;};
    const upload=()=>{device.queue.writeTexture({texture:depth},depthData,{bytesPerRow:width*8},{width,height});device.queue.writeTexture({texture:objects},ownerData,{bytesPerRow:width*4},{width,height});device.queue.writeTexture({texture:macro},macroData,{bytesPerRow:width},{width,height});let previous={data:depthData,width,height};for(const level of hierarchyLevels){previous=H.reduceRangeLevelCPU(previous.data,previous.width,previous.height);device.queue.writeTexture({texture:level.texture},previous.data,{bytesPerRow:level.width*8},{width:level.width,height:level.height});}};
    const sample=(x,y)=>{const i=Math.min(height-1,Math.max(0,Math.floor(y)))*width+Math.min(width-1,Math.max(0,Math.floor(x)));return{objectId:ownerData[i],depth:[depthData[i*2],depthData[i*2+1]],macro:macroData[i]/255};};
    const check=(ok,label,detail=null)=>{checks.push({label,pass:!!ok,...(detail==null?{}:{detail})});if(!ok)throw new Error(label+': '+JSON.stringify(detail));};
    async function read(t,w,h,x,y){
      const stride=Math.ceil(w*8/256)*256,buffer=device.createBuffer({label:'atmosphere-fixture:explicit-readback',size:stride*h,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      const encoder=device.createCommandEncoder();encoder.copyTextureToBuffer({texture:t},{buffer,bytesPerRow:stride},{width:w,height:h});device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);const raw=new Uint16Array(buffer.getMappedRange()),index=y*stride/2+x*4,result=Array.from(raw.slice(index,index+4),G.halfToFloat);buffer.unmap();buffer.destroy();return result;
    }
    async function renderCase(name,options={enabled:true},modify=()=>{},selection=source){
      reset();modify();upload();device.pushErrorScope('validation');
      await producer.update(selection,{...options,wait:true});
      const enc=device.createCommandEncoder({label:'atmosphere-fixture:world-compose'}),clear=enc.beginRenderPass({colorAttachments:[{view:target.createView(),loadOp:'clear',storeOp:'store',clearValue:{r:.02,g:.03,b:.04,a:1}}]});clear.end();producer.encode(enc,target.createView());device.queue.submit([enc.finish()]);await device.queue.onSubmittedWorkDone();
      const error=await device.popErrorScope();check(!error,name+' has no WebGPU validation error',error?.message);
      const actual=await read(producer.outputTexture(),quarterWidth,quarterHeight,20,8),expected=options.visibilityBudget===1?[0,0,0]:A.referenceSample(selection,[82.5,34.5],options,sample);
      check(actual.slice(0,3).every((v,i)=>Math.abs(v-expected[i])<1.5e-5),name+' actual quarter output matches CPU reference',{actual,expected});
      const world=await read(target,width,height,82,34);
      return{name,options,actual,expected,world,diagnostics:producer.diagnostics()};
    }
    const cases=[];
    try{
      for(const quality of ['Medium','High','Ultra'])cases.push(await renderCase('clear-'+quality,{enabled:true,quality}));
      check(cases[0].actual[0]>0&&cases[0].actual[0]>cases[0].actual[1]&&cases[0].actual[1]>cases[0].actual[2],'actual native scattering is faint and warm',cases[0].actual);
      check(cases[0].world.slice(0,3).every((v,i)=>Math.abs(v-([.02,.03,.04][i]+cases[0].actual[i]))<3e-5),'actual full-resolution pass adds into linear HDR world',cases[0].world);
      cases.push(await renderCase('Off',{enabled:false}));
      check(cases.at(-1).actual.slice(0,3).every(v=>v===0),'Off clears the previous actual GPU field');
      cases.push(await renderCase('driver-mismatch',{enabled:true},()=>{},{...source,shadowLightId:'other-light'}));
      check(cases.at(-1).actual.slice(0,3).every(v=>v===0),'different canonical light driver remains neutral');
      cases.push(await renderCase('intervening-macro',{enabled:true},()=>{for(let y=0;y<height;y++)for(let x=32;x<=48;x++)macroData[y*width+x]=255;}));
      check(cases.at(-1).actual.slice(0,3).every(v=>v===0),'macro blocker occludes beyond its finite shadow endpoint');
      cases.push(await renderCase('foreground-wall',{enabled:true},()=>{for(let y=0;y<height;y++)for(let x=32;x<=48;x++){const i=y*width+x;ownerData[i]=7;depthData[i*2]=depthData[i*2+1]=.1;}}));
      check(cases.at(-1).actual.slice(0,3).every(v=>v===0),'canonical foreground ownership blocks the ray');
      const mark=(x,y,id=7)=>{const i=y*width+x;ownerData[i]=id;depthData[i*2]=depthData[i*2+1]=.1;};
      cases.push(await renderCase('single-pixel-column-between-dust-samples',{enabled:true},()=>{for(let y=0;y<height;y++)mark(30,y);}));
      check(cases.at(-1).actual.slice(0,3).every(v=>v===0),'one-pixel intervening ownership cannot fall between dust samples');
      const cornerSource={...source,light:{...source.light,position:[8.5,8.5,22],direction:[74/Math.hypot(74,26),26/Math.hypot(74,26)]}};
      cases.push(await renderCase('closed-corner-tangent',{enabled:true},()=>mark(26,15),cornerSource));
      check(cases.at(-1).actual.slice(0,3).every(v=>v===0),'closed-cell corner touch rejects the thin diagonal blocker');
      cases.push(await renderCase('neighbour-off-ray',{enabled:true},()=>mark(26,16),cornerSource));
      check(cases.at(-1).actual[0]>0,'coarse occupied bounds refine before rejecting an untouched neighbour');
      cases.push(await renderCase('visibility-budget-exhaustion',{enabled:true,visibilityBudget:1},()=>mark(26,16),cornerSource));
      check(cases.at(-1).actual.slice(0,3).every(v=>v===0),'bounded visibility exhaustion fails closed rather than claiming a clear beam');
      cases.push(await renderCase('deeper-owned-floor',{enabled:true},()=>{for(let i=0;i<width*height;i++){ownerData[i]=7;depthData[i*2]=depthData[i*2+1]=.99;}}));
      check(cases.at(-1).actual[0]>0,'deeper owned material receives actual scattering');
      cases.push(await renderCase('unowned-reset',{enabled:true}));
      check(cases.at(-1).actual[0]>0,'a fresh unowned frame does not retain former occlusion');
      check(producer.diagnostics().resourceDiagnostics.resourceCount===2,'actual persistent producer resources remain one field and one uniform',producer.diagnostics().resourceDiagnostics);
      check(errors.length===0,'no uncaptured WebGPU errors',errors);
      return{schema:'steelmoth-native-atmosphere-gpu-probe/v1',pass:true,adapter:Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,adapter.info?.[k]??null])),extent:{width,height},checks,cases,evidenceBoundary:'Actual production WGSL, compute, additive render and texture readback on the reported adapter. Isolated canonical-input fixture; Includes thin/corner ownership and work-budget fail-closed fixtures; not ordinary gameplay, physical-GPU budget or SM-700/701 visual acceptance.'};
    }finally{producer.close();for(const t of textures)t.destroy();device.destroy();}
  }
  root.runNativeAtmosphereGpuProbe=runNativeAtmosphereGpuProbe;
  if(typeof module==='object'&&module.exports)module.exports={runNativeAtmosphereGpuProbe};
})(typeof globalThis!=='undefined'?globalThis:this);

