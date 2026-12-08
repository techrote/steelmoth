'use strict';
const assert=require('node:assert/strict');
const O=require('../engine/webgpu_ownership.js');
const S=require('../engine/webgpu_ssgi.js');
const G=require('../engine/webgpu_gtao.js');
const N=require('../engine/webgpu_gtao_native.js');
const Forward=require('../engine/webgpu_forward_lighting.js');
const F=require('./sm602_ssgi_fixtures.js');
let checks=0;
const close=(a,b,label,tolerance=1e-10)=>{assert(Math.abs(a-b)<=tolerance,`${label}: ${a} != ${b}`);checks++;};
for(const scale of [.5,1,2,3,4,8]){
  for(const layer of [-1,0,1,2])for(const y of [0,100,350,600])for(const height of [0,.25,.75]){
    const depth=O.referenceDepthForPixel(y*scale,height,'dynamic',layer,0,scale).depth01;
    assert.equal(S.layerAt(depth,y*scale,height,scale),layer,'SSGI must recover the same canonical lane at every native raster scale');checks++;
    const surface={worldZ:height*64,layer};
    assert(Forward.surfaceVisible(y*scale,depth,surface,scale),'forward equality must share native ownership conversion');checks++;
    assert(!Forward.surfaceVisible(y*scale,depth-.001,surface,scale),'native foreground actor must reject water/glass behind it');checks++;
  }
  for(const dy of scale<=4?[-1,-.25,0,.5,1]:[]){
    const settings=S.normalizeOptions({enabled:true,pixelScale:scale,worldScale:scale});
    const reference=S.rayDepth(.6,dy,12,S.normalizeOptions({enabled:true}));
    close(S.rayDepth(.6,dy,12*scale,settings),reference,'same authored ray has same ownership depth at native resolution');
  }
  const bytes=N.parameterBytes(640*scale,360*scale,{radius:12,depthScale:34},scale),f=new Float32Array(bytes.buffer);
  close(f[8]/scale,12,'GTAO radius in authored units');close(f[10]/f[8],34/12,'GTAO horizon scaling preserves slope');
  const sbytes=S.parameterBytes(640*scale,360*scale,{worldScale:scale});
  close(new Float32Array(sbytes.buffer)[21],scale,'SSGI GPU receives explicit ownership conversion');
  const forward=Forward.parameterBytes({width:640*scale,height:360*scale,quarterWidth:160*scale,quarterHeight:90*scale,worldScale:scale});
  close(new Float32Array(forward.buffer)[12],scale,'forward GPU receives explicit ownership conversion');
}
const defaultBytes=N.parameterBytes(640,360,{},1);
assert.deepEqual(defaultBytes,G.parameterBytes(640,360,{}),'scale-one GTAO uniform bytes remain exact');checks++;
const f=F.createFixture(),a=S.referenceSSGI(F.input(f),{enabled:true}),b=S.referenceSSGI(F.input(f),{enabled:true,worldScale:1});
assert.deepEqual(a.raw,b.raw,'existing scale-one SSGI remains exact');checks++;
const y=600,scale=4,depth=O.referenceDepthForPixel(y*scale,.5,'dynamic',0,0,scale).depth01;
assert.notEqual(S.layerAt(depth,y*scale,.5),0,'retained mutation witness: omitting native conversion selects the wrong lane');checks++;
console.log(`Native effect units PASS: ${checks} assertions; canonical lane/ray invariance, GTAO radius/slope, unchanged scale-one controls.`);

