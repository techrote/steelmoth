'use strict';
const assert=require('node:assert/strict');
const Scene=require('../engine/render_scene.js');
const Adapter=require('../engine/webgl2_scene_adapter.js');
const {BackendRuntime}=require('../engine/backend_runtime.js');

function fixture(){
  const calls=[],surface={visible:true},renderer={staticMaterialSprites:[],hdArt:{regionMeta(){return{}}}};
  for(const name of ['begin','end',...Adapter.CAPTURE_METHODS])renderer[name]=(...args)=>{calls.push({name,args,surfaceVisible:surface.visible});return name==='end'?'webgl2-presented':undefined};
  const game={renderer,room:{key:'adversarial-room'},state:{objective:3,collected:['a','b'],saveRevision:17},x:44,y:91};
  const bridge=new Adapter.RenderSceneBridge(game),runtime=new BackendRuntime({root:{},storage:{},locationRef:{},documentRef:null});
  runtime._attachedGame=game;game.backendRuntime=runtime;runtime.activeBackend='webgpu';runtime.presentationBackend='webgpu';runtime.requestedBackend='webgpu';runtime.status='ready';
  let closed=0;runtime.presenter={ready:true,consume(){return true},close(){closed++;surface.visible=false}};
  runtime.manager={status:'ready',close(){calls.push({name:'device-close'})}};
  return{game,renderer,bridge,runtime,calls,surface,closed:()=>closed};
}

function failFrame(f,phase){
  const originalStatic=Scene.RenderSceneBuilder.prototype.captureStatic;
  if(phase==='static')Scene.RenderSceneBuilder.prototype.captureStatic=function(){throw new Error('malformed static descriptor')};
  try{f.renderer.begin()}finally{Scene.RenderSceneBuilder.prototype.captureStatic=originalStatic}
  if(phase==='dynamic')f.bridge.builder.captureSprite=function(){throw new Error('malformed dynamic descriptor')};
  f.renderer.add('spark',50,60,2,2,[1,.8,.2],1,true,0);
  if(phase==='finalize')f.bridge.builder.finalize=function(){throw new Error('malformed frame metadata')};
  return f.renderer.end([1,1,1],[],[],{},[]);
}

async function main(){
  const warn=console.warn;console.warn=()=>{};
  try{
    for(const phase of ['static','dynamic','finalize']){
      const f=fixture(),before=JSON.stringify({state:f.game.state,x:f.game.x,y:f.game.y});
      assert.equal(failFrame(f,phase),'webgl2-presented',phase+' failure still presents fallback');
      assert.equal(f.closed(),1);assert.equal(f.surface.visible,false,'stale native surface cannot cover fallback');
      assert.equal(f.runtime.presentationBackend,'webgl2');assert.equal(f.runtime.status,'fallback-scene-capture');
      assert.equal(f.runtime.diagnostics().firstFailure.trigger,'fallback-scene-capture');
      assert.equal(f.bridge.disabled,true);assert.equal(f.bridge.failedFrames,1);assert.deepEqual(f.bridge.pending,[]);
      assert.deepEqual(f.calls.filter(c=>c.name==='add'||c.name==='end').map(c=>[c.name,c.surfaceVisible]),[['add',false],['end',false]],'native surface retires before direct fallback replay');
      assert.equal(JSON.stringify({state:f.game.state,x:f.game.x,y:f.game.y}),before,'renderer failure cannot change gameplay/save authority');
      f.calls.length=0;f.renderer.begin();f.renderer.add('spark',51,60,2,2,[1,.8,.2]);f.renderer.end();
      assert.deepEqual(f.calls.map(c=>c.name),['begin','add','end'],'later frames remain direct and playable');
      f.runtime.activeBackend='webgpu';f.runtime.manager={status:'ready'};
      await assert.rejects(f.runtime._activatePresenter(),/healthy RenderScene bridge/,'manual retry cannot create an orphan overlay over a disabled bridge');
    }
    const unrelated=fixture();assert.equal(unrelated.runtime.sceneCaptureFailed(new Error('stale bridge'),{}),false);assert.equal(unrelated.surface.visible,true,'stale bridge cannot cancel a current presentation');
    const pending=fixture();pending.runtime._pendingPresenter=pending.runtime.presenter;pending.runtime.presenter=null;pending.runtime.presentationBackend='webgl2';
    assert.equal(failFrame(pending,'dynamic'),'webgl2-presented');assert.equal(pending.closed(),1,'partial initialization retires too');
    const gl=fixture();gl.runtime.close();gl.calls.length=0;assert.equal(failFrame(gl,'finalize'),'webgl2-presented');assert.equal(gl.runtime.diagnostics().failureSnapshotCount,0,'ordinary WebGL2 bridge failure does not manufacture a WebGPU failure');
  }finally{console.warn=warn}
  console.log('NATIVE SCENE FALLBACK PASS: static/dynamic/finalize faults, visible surface retirement before replay, next-frame continuity, unchanged gameplay/save state, pending initialization and stale-source guards. CPU lifecycle evidence.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
