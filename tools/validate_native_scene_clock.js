'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Adapter=require('../engine/webgl2_scene_adapter.js');
const Presenter=require('../engine/webgpu_scene_presenter.js');
const source=fs.readFileSync(path.join(__dirname,'../engine/game.js'),'utf8');
const method=source.match(/(?:^|\n)  render\(now\)\{[^\n]+\}/);
assert(method,'original Game.render(now) method must be available');
const render=new Function('return function '+method[0].trim())();
let checks=0;
const eq=(a,b,label)=>{assert.deepEqual(a,b,label);checks++;};
const ok=(x,label)=>{assert.ok(x,label);checks++;};
function fixture(native){
  const calls=[],renderer={nativeW:640,nativeH:360,staticMaterialSprites:[],foliageFX:{ready:true},resizeToDisplaySize:()=>false};
  for(const name of ['begin','end',...Adapter.CAPTURE_METHODS])renderer[name]=(...args)=>{calls.push({name,args});};
  const noop=()=>{},game={renderer,room:{key:'clock-room',index:0},graphics:{lighting:true,waterFX:true},ambientLevel:.1,x:12,y:34,
    ensureBackground:noop,luts:{rgb:()=>[.2,.3,.4]},fx:{list:()=>[]},collectLights:()=>[],collectCasters:()=>[],
    playerLightCone:()=>({enabled:false,x:12,y:19.5,dx:1,dy:0,range:248,intensity:2,color:[1,1,1]}),playerLightVisibilityProfile:()=>[],
    renderFloaterFX:noop,renderHeroGrass:noop,renderTreesBack:noop,renderObjectives:noop,renderMothPickups:noop,renderMiniRobots:noop,renderPlayer:noop,renderForegroundScenery:noop,
    fireflies:{render:noop},creatures:{render:noop},followers:{render:noop,units:[]},flock:{render:noop},particles:{render:noop},
    state:{save:'unchanged'},backendRuntime:{consumeScene:()=>native}};
  Adapter.attachGame(game);
  return{game,calls};
}
for(const native of [false,true]){
  const {game,calls}=fixture(native),before=JSON.stringify({graphics:game.graphics,state:game.state});
  for(const timeMs of [0,1234.5,987654.321,987654.321,42.25]){
    calls.length=0;render.call(game,timeMs);
    const scene=game.renderScene,seconds=timeMs/1000;
    ok(Math.abs(scene.frame.timeMs-timeMs)<=Number.EPSILON*Math.max(1,Math.abs(timeMs))*8,'actual Game.render clock reaches RenderScene');
    eq(scene.overlays.guide.time,seconds,'original guide render time preserved');
    for(const kind of ['water','grass','foliage'])eq(scene.proceduralLayers.find(p=>p.kind===kind).descriptor.time,seconds,'original '+kind+' descriptor unchanged');
    eq(Presenter.scaleScene(scene,1280,720).scene.frame.timeMs,scene.frame.timeMs,'native coordinate scaling cannot scale time');
    const ends=calls.filter(c=>c.name==='end');
    eq(ends.length,native?0:1,'native ownership or original WebGL2 end routing unchanged');
    if(!native)for(const index of [5,6,8,9])eq(ends[0].args[index].time,seconds,'WebGL2 replay retains exact descriptor clock');
    eq(JSON.stringify({graphics:game.graphics,state:game.state}),before,'clock capture cannot mutate gameplay or shared graphics');
  }
}
eq(Adapter.renderTimeMs(),null,'missing clock remains explicitly unknown');
eq(Adapter.renderTimeMs({time:0},{time:5}),0,'zero guide time is authoritative');
eq(Adapter.renderTimeMs({time:NaN},{time:2.5}),2500,'valid procedural clock fallback');
eq(Adapter.renderTimeMs({time:'3'},null,{time:4}),4000,'nonnumeric clock is not silently coerced');
console.log('NATIVE SCENE CLOCK PASS: '+checks+' checks using the original Game.render method; live, zero, frozen and restored render clocks; native scaling and unchanged WebGL2 descriptor replay. No wall-clock substitution.');
