'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const T=require('../engine/webgpu_transparent_fx.js'),G=require('../engine/webgpu_gbuffer.js'),P=require('../engine/webgpu_scene_presenter.js');
const source=fs.readFileSync(path.join(__dirname,'../engine/game.js'),'utf8');
const original=name=>Function('return ({'+source.split('\n').find(line=>line.startsWith('  '+name+'('))+'})')()[name];
const pushQuad=original('_pushQuad'),pushRooted=original('_pushRootedQuad'),drawHdRooted=original('addHDRootedGrass');
const atlas={source_size:[256,256],regions:{fern:[32,48,32,64]}},uv=T.atlasRegion(atlas,'fern');
const near=(a,b,label)=>assert(Math.abs(a-b)<1e-8,`${label}: ${a} versus ${b}`);
let cases=0;
for(const primitive of ['rooted-hd-quad','rooted-quad'])for(const scale of [1,2,3])for(const sway of [-2.8,0,2.8])for(const flip of [false,true]){
  const sprite={id:'rooted',spriteId:'fern',atlas:primitive==='rooted-quad'?'legacy':'hd',primitive,category:'foreground',root:{x:100,y:180,anchorMode:'bottom'},sway,transform:{x:100,y:180,w:16,h:32,rotation:0,flip},style:{alpha:.25,tint:[.5,.7,.9]}};
  const scene={frame:{logicalSize:[640,360]},sprites:[sprite],settings:{}},before=JSON.stringify(scene),native=P.scaleScene(scene,640*scale,360*scale).scene;
  const frame=T.buildCompatibilityFrame(native,atlas),vertices=T.flattenStage(frame,'world-alpha'),expected=[];
  if(primitive==='rooted-hd-quad'){
    const oracle={hdArt:{regions:atlas.regions,region:()=>atlas.regions.fern,uvSubrect(name,sx,sy,sw,sh){const r=G.regionRect(atlas,name,{sx,sy,sw,sh});return{u0:r.u0,v0:r.v0,u1:r.u1,v1:r.v1}}},grassFrontHDNormal:expected,groundHDGrassNormal:[],_pushQuad:pushQuad};
    drawHdRooted.call(oracle,'fern',100*scale,180*scale,16*scale,32*scale,[.5,.7,.9],.25,sway*scale,true,flip);
  }else{
    const tex=flip?{...uv,u0:uv.u1,u1:uv.u0}:uv;
    pushRooted(expected,tex,100*scale,180*scale,16*scale,32*scale,[.5,.7,.9],.25,sway*scale);
  }
  const exact=frame.stages['world-alpha'][0].vertices;
  assert.equal(exact.length/T.VERTEX_FLOATS,expected.length/8,'all original triangles retained');
  for(let i=0;i<expected.length/8;i++)for(let j=0;j<8;j++){
    // The imported legacy helper shadows its blue-channel variable with its
    // upper-row array. Preserve its geometry oracle, not that nonnumeric colour.
    if(primitive==='rooted-quad'&&j===6){assert(Array.isArray(expected[i*8+j]));near(exact[i*T.VERTEX_FLOATS+j],.9,'native blue channel remains numeric')}
    else near(exact[i*T.VERTEX_FLOATS+j],expected[i*8+j],primitive+' imported vertex '+i+'/'+j);
  }
  assert.equal(vertices.length,exact.length,'upload buffer includes all bands');assert.equal(JSON.stringify(scene),before);cases++;
}
const crop={id:'crop',spriteId:'fern',atlas:'hd',category:'dynamic',subrect:{sx:4,sy:12,sw:12,sh:20},transform:{x:30,y:40,w:12,h:20},style:{alpha:.25}};
const frame=T.buildCompatibilityFrame({sprites:[crop],frame:{logicalSize:[64,64]}},atlas),data=frame.stages['world-alpha'][0].vertices,r=G.regionRect(atlas,'fern',crop.subrect);
near(data[2],r.u0,'forward subrect starts within its declared crop');near(data[3],r.v0,'forward subrect preserves source Y');near(data[2*T.VERTEX_FLOATS+3],r.v1,'forward subrect ends within its declared crop');
const rooted={...crop,subrect:null,primitive:'rooted-hd-quad',root:{y:40},sway:1};
const bounded=T.buildCompatibilityFrame({sprites:Array.from({length:641},(_,i)=>({...rooted,id:'bounded:'+i})),frame:{logicalSize:[64,64]}},atlas);
assert.equal(bounded.stats.acceptedSprites,640);assert.equal(bounded.stats.dropped,1);assert.equal(T.flattenStage(bounded,'world-alpha').byteLength,640*4*6*T.VERTEX_STRIDE);
const fake={maxSprites:640,spriteBuffers:new Map(),labelPrefix:'bounded',device:{createBuffer:d=>({size:d.size,destroy(){}})}};
const maximum=640*T.MAX_QUADS_PER_SPRITE*6*T.VERTEX_STRIDE;
T.WebGPUTransparentFX.prototype._ensureSpriteBuffer.call(fake,'world-alpha',maximum);
assert.throws(()=>T.WebGPUTransparentFX.prototype._ensureSpriteBuffer.call(fake,'world-alpha',maximum+4),/bounded sprite capacity/);
assert.equal(new T.WebGPUTransparentFX({device:{queue:{}}}).sampleFilter,'linear','historical controls preserve their filter');
assert.equal(new T.WebGPUTransparentFX({device:{queue:{}},sampleFilter:'nearest'}).sampleFilter,'nearest','HD native consumers can request crisp sampling');
console.log(`NATIVE FORWARD GEOMETRY PASS: ${cases} imported renderer vertex comparisons, anchored HD/legacy bend, native scaling, flip, subrect UVs, 640-source/four-quad hard bounds and explicit crisp sampling. CPU geometry evidence.`);
