'use strict';

// Real presenter queue/capture/upload methods, deferred encoding, and detached
// authored-mask bytes. No browser, GPU timing, or physical admission is inferred.
const assert=require('node:assert/strict');
const P=require('../engine/webgpu_scene_presenter.js');

function deferred(){let resolve;const promise=new Promise(done=>resolve=done);return{promise,resolve};}
function sourceCanvas(bytes){
  return{width:2,height:1,bytes:Uint8ClampedArray.from(bytes),reads:0,retired:false,
    getContext(){return{getImageData:()=>{if(this.retired)throw new Error('retired source canvas read');this.reads++;return{data:this.bytes};}}},
    retire(){this.retired=true;this.width=this.height=1;this.bytes.fill(0);}};
}
function sources(room='wet_relay',revision=1,pixel=17){
  return{background:sourceCanvas([pixel,23,31,255,50,61,72,255]),backgroundRevision:revision,
    waterMask:sourceCanvas([0,0,0,255,255,255,255,255]),waterRevision:revision,waterSignature:room+'|bridge:0'};
}
const scene=(sequence,roomId='wet_relay')=>({frame:{sequence,roomId}});

function fixture(api=P){
  const first=sources(),gate=deferred(),rendered=[],failures=[],uploads=[],masks=[];
  const subject=Object.assign(Object.create(api.WebGPUScenePresenter.prototype),{
    ready:true,closed:false,rendering:false,pending:null,presentationInputCache:null,droppedFrames:0,
    game:{renderer:{webgpuPresentationSources:first}},lastSourceRevision:{background:null,water:null},lastRoomId:null,resources:[],
    device:{createTexture:()=>({destroy(){}})},queue:{writeTexture(_destination,pixels){uploads.push(Array.from(pixels));}},
    water:{setMask(coverage,width,height,identity){masks.push({coverage:Array.from(coverage),width,height,...identity});}},
    onFailure:error=>failures.push(error.message)
  });
  // Preserve the production queue, capture and upload boundaries. Only GPU
  // encoding is replaced by a controllable await and observable byte uploads.
  subject._render=async function(value,retainedInputs=null){
    const inputs=retainedInputs||this._capturePresentationInputs(value);this.testActiveInputs=inputs;
    try{
      this._uploadBackdrop(false,inputs);
      if(value.frame.sequence===1)await gate.promise;
      this._assertOpen();
      if(this.lastRoomId!==value.frame.roomId){this.lastRoomId=value.frame.roomId;this.lastSourceRevision.water=null;}
      this._updateWaterField(value.frame.roomId,inputs);
      rendered.push({sequence:value.frame.sequence,room:value.frame.roomId,
        backgroundRevision:inputs.background?.revision,backgroundPixel:inputs.background?.pixels[0],
        waterRevision:inputs.water?.revision,waterCoverage:Array.from(inputs.water?.coverage||[])});
    }finally{this.testActiveInputs=null;}
  };
  subject._drain=function(value){this.testDrain=api.WebGPUScenePresenter.prototype._drain.call(this,value);return this.testDrain;};
  return{subject,first,gate,rendered,failures,uploads,masks};
}

async function observeRetirement(api=P,crossRoom=false){
  const f=fixture(api),p=f.subject;
  p.consume(scene(1));p.consume(scene(2));
  f.first.background.retire();f.first.waterMask.retire();
  p.game.renderer.webgpuPresentationSources=sources(crossRoom?'pump_choir':'wet_relay',2,93);
  f.gate.resolve();await p.testDrain;
  const result={boundary:crossRoom?'input room change before next frame':'input objective change before next frame',
    rendered:f.rendered,failures:f.failures,ready:p.ready,originalReads:{background:f.first.background.reads,water:f.first.waterMask.reads},
    queuedSourceRevision:1,replacementSourceRevision:2};
  p.close();return result;
}

async function run(){
  let checks=0;
  const same=(actual,expected,label)=>{assert.deepEqual(actual,expected,label);checks++;};
  const ok=(condition,label)=>{assert.ok(condition,label);checks++;};
  for(const crossRoom of [false,true]){
    const result=await observeRetirement(P,crossRoom);
    same(result.rendered.map(value=>[value.sequence,value.room,value.backgroundRevision,value.backgroundPixel,value.waterRevision,value.waterCoverage]),
      [[1,'wet_relay',1,17,1,[0,1]],[2,'wet_relay',1,17,1,[0,1]]],
      'queued frames retain their own source bytes through '+(crossRoom?'room':'objective')+' changes');
    same(result.failures,[],'legitimate later source retirement cannot fail an already accepted scene');
    same(result.ready,true,'pending old room does not trigger native fallback');
    same(result.originalReads,{background:1,water:1},'two accepted scenes share one revision capture before GPU upload');
  }

  const f=fixture(),p=f.subject;
  ok(p.consume(scene(1)),'active scene accepted');
  const oldCache=p.presentationInputCache;
  ok(p.consume(scene(2)),'first pending scene accepted');
  same(p.pending.scene.frame.sequence,2,'pending envelope retains its scene');
  ok(p.pending.presentationInputs.background===oldCache.background,'unchanged pending backdrop shares detached revision');
  ok(p.pending.presentationInputs.water===oldCache.water,'unchanged pending mask shares detached revision');
  same([f.first.background.reads,f.first.waterMask.reads],[1,1],'GPU upload state does not cause repeated source scans');

  const second=sources('wet_relay',2,93);p.game.renderer.webgpuPresentationSources=second;
  p.consume(scene(3));
  const secondCache=p.presentationInputCache;
  const third=sources('pump_choir',3,147);p.game.renderer.webgpuPresentationSources=third;
  p.consume(scene(4,'pump_choir'));
  same(p.pending.scene.frame.sequence,4,'latest pending scene replaces intermediate work');
  same(p.droppedFrames,3,'existing bounded backpressure accounting is preserved');
  ok(p.pending.presentationInputs===p.presentationInputCache,'latest cached revision belongs to the current pending envelope');
  ok(p.presentationInputCache!==oldCache&&p.presentationInputCache!==secondCache,'cache never retains a history of source revisions');
  const retained=new Set([p.testActiveInputs?.background?.pixels,p.pending.presentationInputs.background.pixels,p.presentationInputCache.background.pixels]);
  same(retained.size,2,'only active and latest pending backdrop byte arrays are retained');
  f.first.background.retire();f.first.waterMask.retire();second.background.retire();second.waterMask.retire();third.background.retire();third.waterMask.retire();
  f.gate.resolve();await p.testDrain;
  same(f.rendered.map(value=>value.sequence),[1,4],'superseded pending scenes are never rendered');
  same(f.rendered.map(value=>value.backgroundPixel),[17,147],'active and latest source revisions remain separate');
  same(f.failures,[],'retired canvases are never sampled late');
  same(f.uploads.map(value=>value[0]),[17,147],'actual upload bytes follow selected frame source identity');
  same(f.masks.map(value=>[value.roomId,value.revision]),[['wet_relay','1'],['pump_choir','3']],'mask upload follows selected frame room identity');
  same(p.pending,null,'completed drain releases pending envelope');

  const uploadsBefore=f.uploads.length,masksBefore=f.masks.length,cached=p.presentationInputCache;
  p.consume(scene(5,'pump_choir'));await p.testDrain;
  same(f.uploads.length,uploadsBefore,'unchanged resident backdrop is not uploaded again');
  same(f.masks.length,masksBefore,'unchanged resident water field is not rebuilt');
  same([third.background.reads,third.waterMask.reads],[1,1],'unchanged retired revision remains usable without reread');
  p.lastSourceRevision={background:null,water:null};
  p._uploadBackdrop(false,cached);p._updateWaterField('pump_choir',cached);
  same(f.uploads.length,uploadsBefore+1,'resource rebuild can upload complete cached backdrop');
  same(f.masks.length,masksBefore+1,'resource rebuild can restore complete cached coverage');
  same([third.background.reads,third.waterMask.reads],[1,1],'resource rebuild does not require live source canvases');
  assert.throws(()=>p.consume(scene(6,'wrong_room')),/different room/);checks++;
  same(p.pending,null,'source mismatch is rejected before entering pending queue');
  p.close();
  same(p.presentationInputCache,null,'close retires the latest source cache');
  same(p.consume(scene(7)),false,'closed presenter does not capture or accept more sources');

  const closed=fixture();closed.subject.consume(scene(1));closed.subject.consume(scene(2));closed.subject.close();
  same(closed.subject.pending,null,'closure immediately retires pending frame');
  same(closed.subject.presentationInputCache,null,'closure immediately retires cached pixels');
  closed.gate.resolve();await closed.subject.testDrain;
  same(closed.rendered,[],'closed active frame and pending frame cannot present');
  same(closed.failures,[],'intentional closure is not reported as new native failure');
  same(closed.subject.rendering,false,'closed drain completes without leaving rendering ownership');

  const failed=fixture();failed.subject._render=async()=>{await failed.gate.promise;throw new Error('deliberate encoding failure');};
  failed.subject.consume(scene(1));failed.subject.consume(scene(2));failed.gate.resolve();await failed.subject.testDrain;
  same(failed.failures,['deliberate encoding failure'],'real encoding failures remain visible');
  same(failed.subject.ready,false,'encoding failure cannot remain ready');
  same(failed.subject.pending,null,'failed drain releases pending source envelope');
  same(failed.subject.presentationInputCache,null,'failed drain releases source cache');

  console.log(JSON.stringify({schema:'steelmoth-native-presentation-queue/v1',ok:true,checks,
    boundary:'Production consume/drain/capture/upload methods with controlled await and fake GPU resources. No simulation step is introduced; actual browser presentation and physical performance remain independent gates.'}));
}

module.exports={fixture,observeRetirement,run};
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
