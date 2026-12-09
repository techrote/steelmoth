'use strict';
const assert=require('node:assert/strict');
const T=require('./native_frame_timing.js');
const Perf=require('../engine/webgpu_performance.js');
let checks=0;
function check(name,fn){fn();checks++;console.log('PASS '+name);}
function fakeDevice(timestamp=true){
  const submissions=[],uploads=[],destroyed=[];
  const prototype={
    submit(buffers){assert.equal(this,queue);submissions.push(Array.from(buffers));},
    writeBuffer(...args){assert.equal(this,queue);uploads.push(['buffer',...args]);},
    writeTexture(...args){assert.equal(this,queue);uploads.push(['texture',...args]);},
    copyExternalImageToTexture(...args){assert.equal(this,queue);uploads.push(['external',...args]);}
  };
  const queue=Object.create(prototype);
  let serial=0;
  const device={queue,features:new Set(timestamp?['timestamp-query']:[]),
    createQuerySet(){return{destroy(){destroyed.push('query')}}},
    createBuffer(){return{destroy(){destroyed.push('buffer')}}},
    createCommandEncoder(descriptor={}){
      return{label:descriptor.label,beginComputePass(){return{end(){}}},finish(value={}){return{serial:++serial,label:value.label||''}}};
    }};
  return{device,queue,submissions,uploads,destroyed};
}
check('nearest-rank statistics retain every sample',()=>{
  assert.deepEqual(T.stats([4,1,3,2]),{count:4,meanMs:2.5,medianMs:2,p95Ms:4,minMs:1,maxMs:4});
  for(const values of [[],[1,NaN],[Infinity],[1,-1]])assert.throws(()=>T.stats(values),/retained timing/);
});
check('original own descriptor and inherited methods restored exactly',()=>{
  const object={};const fn=()=>1;
  Object.defineProperty(object,'value',{value:fn,writable:false,enumerable:true,configurable:true});
  const before=Object.getOwnPropertyDescriptor(object,'value');
  const restore=T.replaceMethod(object,'value',original=>()=>original()+1);
  assert.equal(object.value(),2);assert(restore());assert(restore());
  assert.deepEqual(Object.getOwnPropertyDescriptor(object,'value'),before);
  const child=Object.create({value:fn}),reset=T.replaceMethod(child,'value',original=>original);
  assert(Object.hasOwn(child,'value'));assert(reset());assert(!Object.hasOwn(child,'value'));
});
check('encoder labels preserve actual command buffer identity and finish options',()=>{
  const e=fakeDevice(),original=e.device.createCommandEncoder,observer=T.observeEncoders(e.device);
  const encoder=e.device.createCommandEncoder({label:'production-pass'});
  const ownFinish=Object.getOwnPropertyDescriptor(encoder,'finish');
  const buffer=encoder.finish();assert.equal(observer.labels.get(buffer),'production-pass');
  assert(!Object.getOwnPropertyDescriptor(encoder,'finish')||encoder.finish!==ownFinish.value);
  const second=e.device.createCommandEncoder({label:'producer'}).finish({label:'explicit-command'});
  assert.equal(observer.labels.get(second),'explicit-command');assert(observer.restore());assert.equal(e.device.createCommandEncoder,original);
});
check('encoder finish failure still retires its wrapper',()=>{
  const finish=()=>{throw new Error('native finish failure')},encoder={finish};
  const device={createCommandEncoder:()=>encoder},observer=T.observeEncoders(device);
  device.createCommandEncoder();assert.throws(()=>encoder.finish(),/native finish failure/);
  assert.equal(encoder.finish,finish);assert(observer.restore());
});
(async()=>{
  const e=fakeDevice(),native=e.queue.submit,labels=new WeakMap(),command={};labels.set(command,'actual-producer');
  const perf=new Perf.WebGPUPerformanceInstrumentation({device:e.device,queue:{submit:buffers=>native.call(e.queue,buffers)},maxPasses:1,maxCommandSpansPerPass:32});
  await perf.beginFrame('one');let coverage;
  await perf.measureGpuPass('renderer',async scope=>{
    const observer=T.observeQueue(e.queue,scope,labels);
    try{
      e.queue.writeBuffer({},4,new Float32Array(10),2,3);
      e.queue.writeTexture({},new Uint8Array(28),{},{});
      e.queue.copyExternalImageToTexture({},{},{width:2,height:2});
      e.queue.submit([command]);
    }finally{assert(observer.restore());coverage=observer.report;}
  });
  check('real instrumentation submits markers and original work atomically',()=>{
    assert.equal(e.submissions.length,3);assert.equal(e.submissions[0].length,1);assert.equal(e.submissions[1].length,3);assert.equal(e.submissions[1][1],command);assert.equal(e.submissions[2].length,1);
    assert.equal(perf.activeFrame.passes[0].commandSpans.length,1);
    assert.deepEqual(perf.activeFrame.passes[0].commandSpans[0].metadata.labels,['actual-producer']);
    assert.equal(e.queue.submit,native);assert(!Object.hasOwn(e.queue,'submit'));
  });
  check('uploads retain native arguments and are reported separately',()=>{
    assert.equal(e.uploads.length,3);
    assert.deepEqual(coverage.uploads,{writeBuffer:1,writeTexture:1,copyExternalImageToTexture:1,sourceBytes:40});
    assert.equal(coverage.submissions,1);assert.equal(coverage.commandBuffers,1);assert.equal(coverage.unmeasuredSubmissions,0);
  });
  await perf.close();
  check('query resources close without a timing claim from fake GPU',()=>{assert.equal(e.destroyed.filter(x=>x==='query').length,1);assert.equal(e.destroyed.filter(x=>x==='buffer').length,8);assert.equal(perf.frames.length,0);});
  check('overflow preserves renderer submissions and marks incomplete evidence',()=>{
    const e=fakeDevice(),native=e.queue.submit,scope={submit:b=>native.call(e.queue,['start',...b,'end'])},observer=T.observeQueue(e.queue,scope,null,1),a={},b={};
    e.queue.submit([a]);e.queue.submit([b]);assert(observer.restore());
    assert.deepEqual(e.submissions,[['start',a,'end'],[b]]);assert.equal(observer.report.unmeasuredSubmissions,1);
  });
  check('empty native submission remains valid but cannot masquerade as a measured span',()=>{
    const e=fakeDevice(),observer=T.observeQueue(e.queue,{submit(){throw new Error('not expected')}},null);
    e.queue.submit([]);assert(observer.restore());assert.deepEqual(e.submissions,[[]]);assert.equal(observer.report.unmeasuredSubmissions,1);
  });
  check('foreign receiver keeps native brand error behavior',()=>{
    const e=fakeDevice(),observer=T.observeQueue(e.queue,{submit(){}},null);
    assert.throws(()=>e.queue.submit.call({},[{}]));assert(observer.restore());
  });
  check('a competing observer is not overwritten and all other methods restore',()=>{
    const e=fakeDevice(),originalWrite=e.queue.writeBuffer,observer=T.observeQueue(e.queue,{submit(){}},null),foreign=()=>{};
    e.queue.submit=foreign;assert.equal(observer.restore(),false);assert.equal(e.queue.submit,foreign);assert.equal(e.queue.writeBuffer,originalWrite);assert(!Object.hasOwn(e.queue,'writeBuffer'));
  });
  check('invalid bounds refuse before production methods change',()=>{
    const e=fakeDevice(),original=e.queue.submit;
    for(const n of [0,33,1.5,Infinity])assert.throws(()=>T.observeQueue(e.queue,{submit(){}},null,n),/bound/);
    assert.equal(e.queue.submit,original);assert(!Object.hasOwn(e.queue,'submit'));
  });
  console.log('NATIVE FRAME TIMING OBSERVER PASS: '+checks+' API/order/lifetime checks; no GPU execution or timing measured by mocks');
})().catch(error=>{console.error(error);process.exit(1)});
