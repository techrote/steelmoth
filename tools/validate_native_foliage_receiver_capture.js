'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const F=require('../engine/webgpu_foliage.js'),FW=require('../engine/webgpu_forward_lighting.js'),P=require('../engine/webgpu_scene_presenter.js');
const context={SteelMothWebGPUFoliage:F,SteelMothWebGPUForwardLighting:{...FW,assertFresh(source){assert.equal(source.current,true);}},SteelMothWebGPUScenePresenter:P,DataView,Uint32Array,Float32Array,Map,Math,JSON,Error};
vm.createContext(context);vm.runInContext('globalThis.captureFoliageReceiverEvidence='+require('./native_effect_capture.js').captureFoliageReceiverEvidence.toString()+';',context);
let checks=0;const equal=(a,b)=>{assert.deepEqual(a,b);checks++;};
async function rejects(fn,pattern){await assert.rejects(fn,pattern);checks++;}
function fixture(n=20,object=7){
  const instances=Array.from({length:n},(_,i)=>({name:'actual-macro-'+i,category:'BROAD_LEAF',x:10.25+i*4,rootY:14.25+i*2,w:12,h:16,depthLayer:0,depthBias:.0000021,flags:.25,bendScale:1,rootCutoff:.35,bendExponent:1.6,variation:.3}));
  const scale={x:1.5,y:1.5,uniform:1.5},scaled=P.scaleFoliageInstances(instances,scale),bytes=new Uint8Array(Math.max(1,n)*F.OUTPUT_STRIDE),view=new DataView(bytes.buffer),indirect=new Float32Array(64*32*4),rejection=new Float32Array(indirect.length);
  for(let i=0;i<indirect.length;i+=4){indirect.set([.04,.02,.03,1],i);rejection.set([0,0,1,1],i);}
  for(let i=0;i<n;i++){const packed=F.packInstances([scaled[i]]),f=new Float32Array(packed.buffer),u=new Uint32Array(packed.buffer),o=i*F.OUTPUT_STRIDE;for(let k=0;k<3;k++)view.setFloat32(o+k*4,f[12+k]*.4+(object?indirect[k]*f[12+k]*.75:0),true);view.setFloat32(o+12,.92,true);[.4,.6,.75,1].forEach((v,k)=>view.setFloat32(o+16+k*4,v,true));view.setUint32(o+32,u[16],true);view.setUint32(o+36,u[17],true);view.setFloat32(o+40,1.5,true);view.setFloat32(o+44,f[9],true);}
  const p={width:256,height:128,nativeUnits:{scale},submittedFrames:3,completedFrames:3,waitingForGPU:false,game:{renderScene:{settings:{ambient:.1},frame:{timeMs:9000}}},lastFoliageFrame:{instances,timeSeconds:4,descriptorSignature:'room-real',descriptorKey:'room-real|q:3',quality:3,roomId:'wet_relay',source:'gameplay-authority'}};
  p.foliage={valid:true,count:n,generation:1,invalidationCount:3,lastSnapshot:{advancedLighting:true,inputs:{incidentDiffuse:true}},_lastCapture:{current:true},async readback(){return bytes;}};
  p.effects={ssgi:{valid:true,generation:1,updateCount:3,invalidationCount:2,async readback(kind){return{width:64,height:32,data:kind==='indirect'?indirect:rejection};}}};
  let reads=0;p.gb={ownershipRenderCount:3,async readPixel(){reads++;return{g0:[100,80,60,255],g1:[.5,.5,1,1],g2:[0,0,0,0],objectId:object,depth:1};}};
  return{p,get reads(){return reads;},bytes};
}
(async()=>{
  const f=fixture(),r=await context.captureFoliageReceiverEvidence(f.p);
  equal(r.count,20);equal(r.eligibleCount,20);equal(r.inspectedCount,16);equal(r.truncated,true);equal(f.reads<=32,true);equal(r.consumedFrame.timeSeconds,4);equal(r.consumedFrame.sceneTimeSeconds,9);equal(r.rows[0].actualOutput.classFlags,7);equal(r.rows[0].frontBlend,.25);equal(r.rows[0].actualOutput.bend,1.5);equal(r.rows[0].cpuSupportReason,0);equal(r.rows[0].cpuPredictedIndirect.every(v=>v>0),true);equal(r.rows[0].colourMinusRecordedDirectReference.every(v=>v>0),true);equal(JSON.stringify(r.sourceBefore),JSON.stringify(r.sourceAfter));
  const zero=fixture(2,0),z=await context.captureFoliageReceiverEvidence(zero.p);equal(z.rows.every(q=>q.cpuSupportReason===2&&q.cpuPredictedIndirect.every(v=>v===0)),true);equal(z.truncated,false);
  const limited=await context.captureFoliageReceiverEvidence(fixture(3).p,{limit:1});equal(limited.inspectedCount,1);equal(limited.truncated,true);
  const noAdvanced=fixture();noAdvanced.p.foliage.lastSnapshot.advancedLighting=false;await rejects(()=>context.captureFoliageReceiverEvidence(noAdvanced.p),/advanced production/);
  const badCount=fixture();badCount.p.foliage.count--;await rejects(()=>context.captureFoliageReceiverEvidence(badCount.p),/consumed snapshot/);
  const waiting=fixture();waiting.p.waitingForGPU=true;await rejects(()=>context.captureFoliageReceiverEvidence(waiting.p),/completed idle/);
  const corrupt=fixture();new DataView(corrupt.bytes.buffer).setUint32(32,1,true);await rejects(()=>context.captureFoliageReceiverEvidence(corrupt.p),/selected macro receiver/);
  const stale=fixture();const read=stale.p.gb.readPixel;stale.p.gb.readPixel=async(...args)=>{stale.p.effects.ssgi.invalidationCount++;return read(...args);};await rejects(()=>context.captureFoliageReceiverEvidence(stale.p),/frame changed/);
  const replaced=fixture();const read2=replaced.p.foliage.readback;replaced.p.foliage.readback=async()=>{replaced.p.lastFoliageFrame={...replaced.p.lastFoliageFrame};return read2();};await rejects(()=>context.captureFoliageReceiverEvidence(replaced.p),/frame changed/);
  console.log(JSON.stringify({status:'pass',checks,scope:'Observer decoding, bounds and stale-input rejection with mocked readbacks and actual production pack/support/diffuse helpers. No GPU or ordinary-scene qualification claim.'}));
})().catch(e=>{console.error(e);process.exitCode=1;});

