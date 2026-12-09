'use strict';
const assert=require('node:assert/strict');
globalThis.SteelMothNativeEffectCapture=require('./native_effect_capture.js');
const A=require('./native_grade_audit.js');
let checks=0;
const check=(value,label)=>{assert(value,label);checks++;};
const scene={frame:{logicalSize:[640,360]},playerCone:{x:60,y:140,dx:1,dy:0}};
const points=A.samplePoints(scene,960,540,[{category:'static',id:'authored',x:320,y:180}]);
check(points.length===9,'bounded real input sampling population');
check(points[0].nativePixel[0]===126&&points[0].nativePixel[1]===210,'logical samples map once to native pixel coordinates');
check(points.at(-1).label==='authored-material-authored'&&points.at(-1).nativePixel[0]===480,'material sample derives from supplied authored instance');
const many=Array.from({length:100},(_,i)=>({category:'static',id:String(i),x:200+i,y:100+i}));
check(A.samplePoints(scene,1920,1080,many).length<=12,'observer readback remains bounded');
const outside=A.samplePoints({...scene,playerCone:{x:639,y:359,dx:1,dy:1}},960,540,[]);
check(outside.length===4,'off-surface cone sample is omitted without clamping fictitious samples onto geometry');

function fixture(float=true){
  const calls=[],old={id:'prior'},state={framebuffer:old,attachment:45,error:0};
  const gl={READ_FRAMEBUFFER_BINDING:1,READ_BUFFER:2,READ_FRAMEBUFFER:3,COLOR_ATTACHMENT0:10,COLOR_ATTACHMENT1:11,COLOR_ATTACHMENT2:12,
    FLOAT:20,UNSIGNED_BYTE:21,RGBA:22,BACK:23,NO_ERROR:0,
    getParameter(key){return key===1?state.framebuffer:state.attachment;},
    bindFramebuffer(_target,value){state.framebuffer=value;},readBuffer(value){state.attachment=value;},
    getError(){const result=state.error;state.error=0;return result;},
    readPixels(x,y,w,h,format,type,values){calls.push({x,y,w,h,format,type,attachment:state.attachment,framebuffer:state.framebuffer});values.set(type===20?[.5,.5,1,.88]:[51,102,153,255]);}
  };
  return{gl,calls,state,old,renderer:{gl,nativeW:960,nativeH:540,gbuffer:{floatOK:float,fbo:{id:'gbuffer'}},deferredCopy:{fbo:{id:'opaque'}},scene:{fbo:{id:'world'}}}};
}
for(const float of [true,false]){
  const f=fixture(float),row=A.readWebGLPixel(f.renderer,{nativePixel:[126,210]});
  check(f.calls.length===6,'all original material/opaque/world/presentation channels actually read');
  check(f.calls.every(c=>c.x===126&&c.y===329&&c.w===1&&c.h===1),'only WebGL readback origin is inverted');
  check(f.calls[1].type===(float?f.gl.FLOAT:f.gl.UNSIGNED_BYTE),'material channel readback respects original target representation');
  check(row.g0[0]===51&&row.worldBeforePostRGB8[0]===51,'code-valued buffers remain bytes');
  check(Math.abs(row.g1[0]-(float?.5:.2))<1e-6,'numeric material channels decode once');
  check(f.state.framebuffer===f.old&&f.state.attachment===45,'original read framebuffer restored');
}
const failed=fixture();failed.state.error=1282;
assert.throws(()=>A.readWebGLPixel(failed.renderer,{nativePixel:[1,1]}),/readback error/);checks++;
check(failed.state.framebuffer===failed.old&&failed.state.attachment===45,'failed readback still restores original framebuffer');
const initial={gtao:'Medium',ssgi:'Off',atmosphere:'Off',waterLighting:false,foliageLighting:false,shadowEdges:'Soft',presentationGrade:'Night'};
globalThis.steelMothWebGPUEffectsRuntime={settings:()=>({...initial})};
const authority={foliage:{timeSeconds:1,sources:[{recoveryA:{age:.25}}]},water:{timeSeconds:1,ripples:[]}};
let capturedClock=null;
globalThis.SteelMothWebGL2SceneAdapter={captureFoliageFrame:()=>structuredClone(authority.foliage),captureWaterFrame(_r,_room,clock){capturedClock=clock;return structuredClone(authority.water);}};
const presenter={closed:false},campaign={runtime:{presenter},game:{renderer:{},room:{key:'actual-room'},renderScene:{frame:{timeMs:1000}},graphics:{shadowLift:-.1,contrast:1.12},renderSceneBridge:{originals:{begin(){}},adapter:{consume(){}}}},report:{simulationSteps:12},healthy(){},progress:()=>({position:[20,30],room:1})};
const observer=new A.OriginalGradeAudit(campaign);observer.scene=structuredClone(campaign.game.renderScene);
const E=globalThis.SteelMothNativeEffectCapture;
observer.identity={progress:E.stable(campaign.progress()),graphics:E.stable(campaign.game.graphics),scene:E.stable(observer.scene),authority:E.stable(observer.authority()),simulationSteps:12};
observer.held('same authority');checks++;
check(capturedClock===1000,'water snapshot uses the captured render clock');
authority.foliage.sources[0].recoveryA.age+=.01;
assert.throws(()=>observer.held('mutated recovery'),/authority changed/);checks++;
check(campaign.game.graphics.shadowLift===-.1&&campaign.game.graphics.contrast===1.12,'observer does not change authored toe');
console.log(JSON.stringify({ok:true,checks,boundary:'Observer coordinates, byte/float readback, framebuffer cleanup and nested authority rejection with mocks; actual browser comparison remains required.'}));
