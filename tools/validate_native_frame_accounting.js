'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const A=require('./native_frame_accounting.js');
let checks=0;
async function check(name,fn){await fn();checks++;console.log('PASS '+name);}
function fakeFrame(mode='normal'){
  const p={ready:true,closed:false,rendering:false,pending:null,waitingForGPU:false,completedFrames:3,submittedFrames:3,droppedFrames:0,lastError:null,lastHostCompletionWaitMs:0,
    async _drain(){this.rendering=true;this.submittedFrames++;await Promise.resolve();this.lastHostCompletionWaitMs=.01;this.completedFrames++;this.rendering=false;}};
  const runtime={presenter:p,presentationBackend:'webgpu'};
  const game={render(time){
    if(mode==='throw')throw new Error('original render failed');
    if(mode==='no-drain')return;
    p._drain({frame:{timeMs:time}});
    if(mode==='double-drain')p._drain({});
    if(mode==='fallback')runtime.presentationBackend='webgl2';
    if(mode==='competing')this.__smBenchmarkHooks={onFrame(){}};
    if(mode!=='no-hook')this.__smBenchmarkHooks.onFrame({cpuScenePrepMs:.01,cpuSubmitMs:.02,cpuTotalMs:.03,lightCount:2,casterCount:4});
  }};
  return{game,presenter:p,runtime,timeMs:100,timeoutMs:100};
}
(async()=>{
  await check('actual game light and player producers retain a frozen frame clock',()=>{
    const source=fs.readFileSync(path.join(__dirname,'../engine/game.js'),'utf8');
    const lightSource=source.slice(source.indexOf('  collectLights('),source.indexOf('  collectCasters('));
    const playerSource=source.slice(source.indexOf('  renderPlayer('),source.indexOf('  renderMothPickups('));
    let wall=0;const context={performance:{now:()=>wall},clamp:(x,a,b)=>Math.max(a,Math.min(b,x)),PLAYER_OMNI_LIGHT_RADIUS:72,PLAYER_OMNI_LIGHT_INTENSITY:.2};
    const methods=vm.runInNewContext('({'+lightSource+','+playerSource+'})',context),draws=[];
    const game={graphics:{},playerLightOrigin:()=>({x:24,y:32}),luts:{rgb:(_group,value)=>[value/255,.3,.2]},
      x:24,y:32,vx:0,vy:0,pulseLight:0,currentObjective:null,followers:{units:[]},room:{mothPickups:[]},state:{hasMoth:()=>false},
      flock:{m:[]},creatures:{units:[]},fireflies:{f:[{x:40,y:90,idx:1},{x:120,y:150,idx:2},{x:300,y:210,idx:3}]},
      playerActionUntil:1800,playerActionKind:'interact',playerFacing:1,hdTint:()=>[1,1,1],
      art:{roles:{player:{idle:['idle'],interact:['action']}},regions:{idle:{},action:{}},worldSize:()=>[10,20]},
      renderer:{addHD(...args){draws.push(args);}}};
    const snapshot=JSON.stringify(game),at1200=[];
    for(wall of [0,900,1800,99000]){
      at1200.push(JSON.stringify(methods.collectLights.call(game,1200)));
      methods.renderPlayer.call(game,1200);assert.equal(draws.at(-1)[0],'action');
    }
    assert(at1200.every(value=>value===at1200[0]));assert.equal(JSON.parse(at1200[0]).at(-1).x,120);
    assert.equal(new Set([0,900,1800].map(time=>{wall=time;return JSON.stringify(methods.collectLights.call(game));})).size,3,
      'negative witness: legacy/default wall-clock selection changes despite a stationary scene');
    wall=1200;assert.equal(JSON.stringify(methods.collectLights.call(game)),at1200[0],'same ordinary clock retains the original light selection');
    methods.renderPlayer.call(game,1800);assert.equal(draws.at(-1)[0],'idle','action expires at the authoritative frame boundary');
    assert.equal(JSON.stringify(game),snapshot,'render-only producers do not mutate gameplay or advance simulation');
  });
  await check('actual Game.render forwards its supplied clock without changing CPU timing hooks',()=>{
    const source=fs.readFileSync(path.join(__dirname,'../engine/game.js'),'utf8');
    const renderSource=source.slice(source.indexOf('  render(now){const benchmarkStart'),source.indexOf('  renderObjectives(now){'));
    let wall=100;const render=vm.runInNewContext('({'+renderSource+'}).render',{performance:{now:()=>++wall}}),observed=[];
    const noop=()=>{},game={graphics:{},ambientLevel:.68,x:3,y:5,__smBenchmarkHooks:{onFrame(value){observed.push(['hook',value]);}},
      ensureBackground:noop,renderFloaterFX:noop,renderHeroGrass:noop,renderTreesBack:noop,renderObjectives:noop,renderMothPickups:noop,
      renderMiniRobots:noop,renderPlayer(time){observed.push(['player',time]);},renderForegroundScenery:noop,
      fireflies:{render:noop},creatures:{render:noop},followers:{render:noop,units:[]},flock:{render:noop},particles:{render:noop},
      luts:{rgb:()=>[1,1,1]},playerLightCone:()=>({}),playerLightVisibilityProfile:()=>({}),fx:{list:()=>[]},
      collectLights(time){observed.push(['lights',time]);return[];},collectCasters:()=>[],
      renderer:{resizeToDisplaySize:()=>false,begin:noop,end:noop,foliageFX:{ready:true}}};
    render.call(game,1200);assert.equal(observed[0][1],1200);assert.equal(observed[1][1],1200);
    const hook=observed[2][1];assert.equal(hook.cpuScenePrepMs,1);assert.equal(hook.cpuSubmitMs,1);assert.equal(hook.cpuTotalMs,2);
  });
  await check('workload normalization removes only delivery sequence',()=>{
    const scene={frame:{sequence:1,timeMs:10,foliage:{timeSeconds:1,instances:[{bend:.1}]}},sprites:[{x:4}],lights:[{intensity:2}]};
    const normalized=A.normalizedScene(scene);assert(!('sequence'in normalized.frame));assert.equal(scene.frame.sequence,1);
    assert.deepEqual(normalized,{frame:{timeMs:10,foliage:{timeSeconds:1,instances:[{bend:.1}]}},sprites:[{x:4}],lights:[{intensity:2}]});
    assert.throws(()=>A.normalizedScene({frame:{}}),/sequence/);
  });
  await check('ordinary boundary awaits original drain and retains exact CPU hook',async()=>{
    const f=fakeFrame(),drain=f.presenter._drain,render=f.game.render;const row=await A.ordinaryFrame(f);
    assert.equal(row.completedDelta,1);assert.equal(row.submittedDelta,1);assert.equal(row.droppedDelta,0);assert(row.restored);
    assert.equal(row.cpuScenePrepMs,.01);assert.equal(row.cpuSceneSubmitMs,.02);assert.equal(row.cpuSynchronousTotalMs,.03);assert.equal(row.lastHostCompletionWaitMs,.01);
    for(const k of ['completeFrameWallMs','renderCallWallMs','nativeDrainWallMs'])assert(Number.isFinite(row[k])&&row[k]>=0);
    assert(row.completeFrameWallMs>=row.renderCallWallMs);assert.equal(f.presenter._drain,drain);assert.equal(f.game.render,render);assert(!Object.hasOwn(f.game,'__smBenchmarkHooks'));
  });
  await check('existing hooks run and original property descriptor is restored',async()=>{
    const f=fakeFrame();let calls=0;const hooks={onFrame(){calls++;}};
    Object.defineProperty(f.game,'__smBenchmarkHooks',{configurable:true,writable:false,enumerable:true,value:hooks});
    const original=Object.getOwnPropertyDescriptor(f.game,'__smBenchmarkHooks');await A.ordinaryFrame(f);
    assert.equal(calls,1);assert.deepEqual(Object.getOwnPropertyDescriptor(f.game,'__smBenchmarkHooks'),original);
  });
  for(const [mode,pattern]of [['throw',/original render failed/],['no-drain',/exactly one/],['no-hook',/CPU boundary/],['double-drain',/exactly one/],['fallback',/changed backend/]]){
    await check(mode+' preserves the failure and restores original hooks',async()=>{const f=fakeFrame(mode),drain=f.presenter._drain;await assert.rejects(A.ordinaryFrame(f),pattern);assert.equal(f.presenter._drain,drain);assert(!Object.hasOwn(f.game,'__smBenchmarkHooks'));});
  }
  await check('observer does not overwrite competing ownership',async()=>{
    const f=fakeFrame('competing');await assert.rejects(A.ordinaryFrame(f),/ownership changed/);assert(Object.hasOwn(f.game,'__smBenchmarkHooks'));
  });
  await check('uncompleted original drain is deadline failure',async()=>{
    const f=fakeFrame();f.timeoutMs=5;f.presenter._drain=()=>new Promise(()=>{});const original=f.presenter._drain;
    await assert.rejects(A.ordinaryFrame(f),/deadline/);assert.equal(f.presenter._drain,original);assert(!Object.hasOwn(f.game,'__smBenchmarkHooks'));
  });
  await check('unavailable or busy renderer refuses before mutation',async()=>{
    for(const state of [{ready:false},{rendering:true},{pending:{}},{closed:true},{waitingForGPU:true}]){
      const f=fakeFrame();Object.assign(f.presenter,state);const original=f.presenter._drain;
      await assert.rejects(A.ordinaryFrame(f),/ready idle/);assert.equal(f.presenter._drain,original);
    }
  });
  await check('resource observation preserves identity and excludes timestamp encoders',()=>{
    const buffer={},commands=[],device={createBuffer(desc){assert.equal(this,device);return buffer;},createBindGroup(desc){return desc;},createCommandEncoder(desc){commands.push(desc);return desc;}};
    const original=device.createBuffer,observer=A.observeResources(device);
    assert.equal(device.createBuffer({label:'producer:uniform'}),buffer);device.createBindGroup({label:'producer:bind'});
    device.createCommandEncoder({label:'NativeMatchedTiming:start'});device.createCommandEncoder({label:'producer:frame'});
    assert(observer.restore());assert.equal(device.createBuffer,original);assert.equal(observer.report.calls.createBuffer,1);assert.equal(observer.report.calls.createBindGroup,1);assert.equal(observer.report.calls.createCommandEncoder,1);assert.equal(commands.length,2);
    assert.equal(observer.report.labels['createCommandEncoder:producer:frame'],1);
  });
  await check('resource exceptions retain native behavior and count attempted calls',()=>{
    const device={createTexture(){throw new Error('actual failure');}},original=device.createTexture,observer=A.observeResources(device);
    assert.throws(()=>device.createTexture({label:'failed-texture'}),/actual failure/);assert(observer.restore());assert.equal(device.createTexture,original);assert.equal(observer.report.calls.createTexture,1);
  });
  await check('resource cleanup preserves a competing method and restores the rest',()=>{
    const device={createBuffer(){},createTexture(){}},texture=device.createTexture,observer=A.observeResources(device),foreign=()=>{};
    device.createBuffer=foreign;assert.equal(observer.restore(),false);assert.equal(device.createBuffer,foreign);assert.equal(device.createTexture,texture);
  });
  console.log('NATIVE FRAME ACCOUNTING PASS: '+checks+' boundary/lifetime checks; mocks establish no GPU, compatibility, or performance result');
})().catch(error=>{console.error(error);process.exitCode=1;});
