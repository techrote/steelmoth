'use strict';

// Untimed observation of the retained original WebGL2 renderer and the native
// presenter, both consuming one current ordinary-game RenderScene. This does not
// select a backend, advance the game, or change authored post/light settings.
(() => {
  const E=globalThis.SteelMothNativeEffectCapture;
  const ORIGINAL=Object.freeze({gtao:'Off',ssgi:'Off',atmosphere:'Off',waterLighting:false,
    foliageLighting:false,shadowEdges:'Soft',presentationGrade:'Original'});
  const copy=value=>structuredClone(value);
  const settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

  function samplePoints(scene,width,height,instances=[]){
    const logical=scene.frame.logicalSize,points=[],seen=new Set();
    const add=(label,x,y)=>{
      if(!Number.isFinite(x+y)||x<0||y<0||x>=logical[0]||y>=logical[1])return;
      const px=clamp(Math.floor(x/logical[0]*width),0,width-1),py=clamp(Math.floor(y/logical[1]*height),0,height-1),key=px+','+py;
      if(!seen.has(key)){seen.add(key);points.push({label,logical:[x,y],nativePixel:[px,py]});}
    };
    const cone=scene.playerCone;
    if(cone)for(const distance of [24,64,112,192])add('authored-cone-distance-'+distance,cone.x+cone.dx*distance,cone.y+cone.dy*distance);
    // Fixed observation coordinates do not add surfaces or lights. Ownership
    // readback below identifies what actually occupies each sampled pixel.
    for(const [x,y]of [[80,224],[208,224],[368,224],[512,224]])add('room-field-'+x+'-'+y,x,y);
    const material=instances.filter(p=>p.category==='static');
    material.sort((a,b)=>Math.hypot(a.x-(cone?.x||0),a.y-(cone?.y||0))-Math.hypot(b.x-(cone?.x||0),b.y-(cone?.y||0)));
    for(const p of material.slice(0,4))add('authored-material-'+p.id,p.x,p.y);
    return points.slice(0,12);
  }

  function readWebGLPixel(renderer,point){
    const gl=renderer.gl,[x,y]=point.nativePixel,py=renderer.nativeH-1-y;
    const previous=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),previousBuffer=gl.getParameter(gl.READ_BUFFER);
    const read=(framebuffer,attachment,type)=>{
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,framebuffer);gl.readBuffer(attachment);
      const values=type===gl.FLOAT?new Float32Array(4):new Uint8Array(4);
      gl.readPixels(x,py,1,1,gl.RGBA,type,values);
      const error=gl.getError();if(error!==gl.NO_ERROR)throw new Error('Original grade WebGL readback error 0x'+error.toString(16));
      return Array.from(values);
    };
    try{
      const gbuffer=renderer.gbuffer,float=gbuffer.floatOK?gl.FLOAT:gl.UNSIGNED_BYTE;
      const g0=read(gbuffer.fbo,gl.COLOR_ATTACHMENT0,gl.UNSIGNED_BYTE),g1=read(gbuffer.fbo,gl.COLOR_ATTACHMENT1,float),g2=read(gbuffer.fbo,gl.COLOR_ATTACHMENT2,float);
      return{g0,g1:gbuffer.floatOK?g1:g1.map(v=>v/255),g2:gbuffer.floatOK?g2:g2.map(v=>v/255),
        opaqueBeforeForwardRGB8:read(renderer.deferredCopy.fbo,gl.COLOR_ATTACHMENT0,gl.UNSIGNED_BYTE),
        worldBeforePostRGB8:read(renderer.scene.fbo,gl.COLOR_ATTACHMENT0,gl.UNSIGNED_BYTE),
        presentedRGB8:read(null,gl.BACK,gl.UNSIGNED_BYTE)};
    }finally{gl.bindFramebuffer(gl.READ_FRAMEBUFFER,previous);gl.readBuffer(previousBuffer);}
  }

  class OriginalGradeAudit{
    constructor(campaign){
      if(!E)throw new Error('Load the ordinary native effect observer before the grade audit');
      this.c=campaign;this.p=campaign.runtime.presenter;this.fx=globalThis.steelMothWebGPUEffectsRuntime;
      this.bridge=campaign.game.renderSceneBridge;this.options=this.fx.settings();this.closed=false;
      this.report={schema:'steelmoth-original-grade-domain-audit/v1',ok:false,rows:[],
        physicalAcceptance:false,visualAcceptance:false,performanceAcceptance:false,
        boundary:'One current ordinary-game RenderScene, original controls and retained original WebGL2 adapter versus native presentation. Authored lighting/post values are unchanged. Native optional effects are Off. The renderers retain their existing visibility, material and colour-domain contracts, so equal inputs do not assert pixel parity.'};
      if(!this.bridge?.originals?.begin||!this.bridge?.adapter?.consume)throw new Error('Retained ordinary WebGL2 adapter unavailable');
    }
    authority(){
      const adapter=globalThis.SteelMothWebGL2SceneAdapter,g=this.c.game;
      return{foliage:adapter.captureFoliageFrame(g.renderer,g.room.key),
        water:adapter.captureWaterFrame?adapter.captureWaterFrame(g.renderer,g.room.key,this.scene?.frame.timeMs??g.renderScene?.frame.timeMs):null};
    }
    held(label){
      this.c.healthy(label);
      if(this.c.runtime.presenter!==this.p||this.p.closed)throw new Error(label+': live native presenter changed');
      if(this.identity){
        if(E.stable(this.c.progress())!==this.identity.progress||E.stable(this.c.game.graphics)!==this.identity.graphics||
           E.stable(this.scene)!==this.identity.scene||E.stable(this.authority())!==this.identity.authority||
           this.c.report.simulationSteps!==this.identity.simulationSteps)throw new Error(label+': captured gameplay/material authority changed');
      }
    }
    async nativeFrame(label){
      await this.c.idle(label);this.held(label);const before=this.p.completedFrames;
      if(!this.p.consume(this.scene))throw new Error(label+': native captured scene refused');
      await this.c.idle(label);this.held(label);
      if(this.p.completedFrames!==before+1)throw new Error(label+': native frame did not complete exactly once');
    }
    async initialize(){
      await this.c.idle('Original grade audit start');this.c.keys();
      this.fx.setOptions(ORIGINAL,{persist:false,source:'original-grade-domain-audit'});
      await this.c.render('ordinary current state for grade-domain audit');
      this.scene=copy(this.c.game.renderScene);
      this.identity={progress:E.stable(this.c.progress()),graphics:E.stable(this.c.game.graphics),scene:E.stable(this.scene),
        authority:E.stable(this.authority()),simulationSteps:this.c.report.simulationSteps};
      this.report.identity={sceneSha256:await E.digest(this.scene),progressSha256:await E.digest(this.c.progress()),
        authoritySha256:await E.digest(this.authority()),extent:[this.p.width,this.p.height],logicalTimeMs:this.scene.frame.timeMs,
        room:this.scene.frame.roomId,authoredSettings:copy(this.scene.settings),options:copy(ORIGINAL),
        canonicalLights:copy(this.scene.lights),playerCone:this.scene.playerCone?{...copy(this.scene.playerCone),visibility:'retained in exact frozen scene'}:null};
      const p=this.p,canvas=this.c.game.renderer.webgpuPresentationSources.background;
      if(!canvas)throw new Error('Retained authored room background unavailable');
      this.background=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
      this.report.identity.background={width:canvas.width,height:canvas.height,sha256:await E.digest(new Uint8Array(this.background.data))};
      p.effects.invalidate('original-grade-domain-audit');p.bloomTemporal.invalidate('original-grade-domain-audit');
      for(let i=0;i<3;i++)await this.nativeFrame('Original grade native settle '+i);
      const P=globalThis.SteelMothWebGPUScenePresenter,G=globalThis.SteelMothWebGPUGBuffer;
      const logicalInstances=p.api.Ownership.buildOwnershipSceneInstances(P.scaleScene(this.scene,640,360,p.api.Pseudo,p.api.Lighting).scene,this.c.game.art.manifest);
      const points=samplePoints(this.scene,p.width,p.height,logicalInstances),owners=new Map(logicalInstances.map(v=>[v.objectId,{id:v.id,spriteId:v.spriteId,category:v.category}]));
      for(const point of points){
        const [x,y]=point.nativePixel,native=await p.gb.readPixel(x,y);
        native.opaqueBeforeForwardLinear=await p.gb._readTexturePixel({handle:p.lighting.outputTexture(),width:p.width,height:p.height},x,y,'rgba16float');
        native.worldBeforePostLinear=await p.gb._readTexturePixel({handle:p.world,width:p.width,height:p.height},x,y,'rgba16float');
        const bx=Math.floor((x+.5)/p.width*this.background.width),by=Math.floor((y+.5)/p.height*this.background.height),offset=(by*this.background.width+bx)*4;
        const authoredBackground=Array.from(this.background.data.slice(offset,offset+4));
        this.report.rows.push({...point,owner:owners.get(native.objectId)||null,native,
          authoredBackgroundRGB8:authoredBackground,expectedUnownedNativeAlbedo:G.srgbToLinear(authoredBackground.slice(0,3).map(v=>v/255))});
        this.held('Original grade native pixel readback');
      }
      this.report.native={settings:copy(this.scene.settings),grade:p.presentationGrade,diagnostics:p.diagnostics(),
        g0Domain:'linear albedo quantized to RGBA8',sceneDomain:'linear RGBA16F',
        lightDomain:'authored sRGB RGB decoded during canonical construction',postDomain:'linear artistic controls followed by exactly one IEC sRGB OETF'};
      this.p.canvas.style.display='block';await settle();this.held('Original grade native visible');return this.report;
    }
    async webgl(){
      await this.c.idle('Original grade retained WebGL2');this.held('Original grade retained WebGL2');
      const r=this.c.game.renderer,g=r.gl;
      if(r.nativeW!==this.p.width||r.nativeH!==this.p.height)throw new Error('Original grade renderer extents differ');
      const existing=g.getError();if(existing!==g.NO_ERROR)throw new Error('Pre-existing WebGL error 0x'+existing.toString(16));
      this.p.canvas.style.display='none';
      // Ordinary retained adapter methods, one captured current frame. No Game
      // update, input spoof, backend selection, surface substitution or regrade.
      this.bridge.originals.begin();this.bridge.adapter.consume(this.scene);g.finish();
      for(const row of this.report.rows)row.webgl=readWebGLPixel(r,row);
      this.held('Original grade retained WebGL2 rendered');
      this.report.webgl={renderer:'retained original GLRenderer through WebGL2SceneAdapter',settings:copy(this.scene.settings),
        g0Domain:'authored code-valued albedo in RGBA8; no sRGB texture decode',sceneDomain:'RGBA8 code-valued lighting/composition',
        lightDomain:'authored light RGB passed unchanged',postDomain:'same numeric artistic controls on code-valued scene; terminal pow(c,0.96)',
        framebufferFloatMaterialChannels:!!r.gbuffer.floatOK,presented:true};
      await settle();this.held('Original grade retained WebGL2 visible');return this.report;
    }
    async close(){
      if(this.closed)return this.report;this.closed=true;
      this.p.canvas.style.display='block';this.fx.setOptions(this.options,{persist:false,source:'original-grade-domain-audit-restore'});
      if(this.scene&&this.p.ready){await this.nativeFrame('Original grade audit restore');await settle();}
      this.report.controlsRestored=E.stable(this.fx.settings())===E.stable(this.options);
      this.report.ok=!!this.report.webgl&&this.report.rows.length>=8&&this.report.rows.every(r=>r.webgl)&&this.report.controlsRestored;
      if(this.identity)this.held('Original grade audit final authority');
      this.report.authoredAuthorityUnchanged=!!this.identity;return this.report;
    }
  }
  const api={OriginalGradeAudit,samplePoints,readWebGLPixel,options:ORIGINAL};
  globalThis.SteelMothOriginalGradeAudit=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})();
