'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const G=require('../engine/webgpu_gbuffer.js'),O=require('../engine/webgpu_ownership.js'),P=require('../engine/webgpu_scene_presenter.js'),T=require('../engine/render_transform.js');
const source=fs.readFileSync(path.join(__dirname,'../engine/game.js'),'utf8');
const start=source.indexOf('  addHDRootedGrass('),end=source.indexOf('\n  recordMaterialSprite(',start);
assert(start>=0&&end>start,'imported compatibility grass oracle must be present');
const original=Function('return ({'+source.slice(start,end)+'})')().addHDRootedGrass;
const atlas={source_size:[256,256],world_scale:.18,regions:{fern:[32,48,32,64]},region_meta:{fern:{world_scale:1}}};
const near=(a,b,label)=>assert(Math.abs(a-b)<1e-8,`${label}: ${a} versus ${b}`);
let cases=0;
for(const category of ['ground','foreground'])for(const scale of [1,2,3])for(const sway of [-2.8,0,2.8])for(const flip of [false,true]){
  const sprite={id:'hero-fern',category,atlas:'hd',spriteId:'fern',primitive:'rooted-hd-quad',root:{x:100,y:180,anchorMode:'bottom'},rooted:true,sway,transform:{x:100,y:180,w:16,h:32,rotation:0,flip},style:{alpha:1,tint:[1,1,1],glow:false}};
  const scene={frame:{logicalSize:[640,360]},sprites:[sprite],materials:[],settings:{}},before=JSON.stringify(scene);
  const native=P.scaleScene(scene,640*scale,360*scale).scene,derived=native.sprites[0],instances=O.buildOwnershipSceneInstances(native,P.nativeOwnershipAtlas(atlas,scale));
  assert.equal(instances.length,4,'every opaque rooted HD sprite has all four authored bands');
  const reference=[],r=atlas.regions.fern,oracle={hdArt:{regions:atlas.regions,region:()=>r,uvSubrect(name,sx,sy,sw,sh){const uv=G.regionRect(atlas,name,{sx,sy,sw,sh});return{u0:uv.u0,v0:uv.v0,u1:uv.u1,v1:uv.v1}}},grassFrontHDNormal:[],groundHDGrassNormal:[],_pushQuad(_arr,uv,x,y,w,h){reference.push({uv,x,y,w,h})}};
  original.call(oracle,'fern',100*scale,180*scale,16*scale,32*scale,[1,1,1],1,sway*scale,category==='foreground',flip);
  assert.equal(new Set(instances.map(q=>q.objectId)).size,1,'bend bands share a stable surface owner');
  for(let i=0;i<4;i++){
    const a=instances[i],b=reference[i];for(const key of ['x','y','w','h'])near(a[key],b[key],`${category}/${scale}/${sway}/${flip} band ${i} ${key}`);
    const uv=a.flip?[a.uv[2],a.uv[1],a.uv[0],a.uv[3]]:a.uv;
    [b.uv.u0,b.uv.v0,b.uv.u1,b.uv.v1].forEach((v,j)=>near(uv[j],v,'band atlas coordinates'));
    near(a.rootY,180*scale,'shared root unchanged by bend');assert(a.y+a.h*.5<=180*scale+1e-8,'band cannot extend below its draw root');
    near(a.depthLayer,category==='ground'?-1:1,'canonical category depth lane retained');
    near(a.heightFactor,instances[0].heightFactor,'crop cannot change full-sprite height calibration');
  }
  near(Math.min(...instances.map(q=>q.y-q.h*.5)),148*scale,'complete sprite tip retained');
  near(derived.sway,sway*scale,'native scaling includes authored bend displacement');
  assert.equal(JSON.stringify(scene),before,'presentation geometry never mutates source scene');cases++;
}
const centered={frame:{logicalSize:[64,64]},sprites:[{id:'auto-height',atlas:'hd',spriteId:'fern',category:'dynamic',transform:{x:20,y:30,w:10,h:null},style:{alpha:1}}]};
assert.equal(G.buildSceneInstances(centered,atlas)[0].h,20,'omitted height preserves atlas aspect ratio');
assert.equal(G.buildSceneInstances({...centered,sprites:[{...centered.sprites[0],category:'ground'}]},atlas).length,1,'opaque HD ground sprites participate');
assert.equal(G.buildSceneInstances({...centered,sprites:[{...centered.sprites[0],category:'top'}]},atlas).length,0,'top/UI remains outside ownership');
assert.equal(G.buildSceneInstances({...centered,sprites:[{...centered.sprites[0],style:{alpha:.49}}]},atlas).length,0,'transparent participation boundary unchanged');
console.log(`NATIVE MATERIAL COVERAGE PASS: ${cases} independent imported-renderer rooted grass cases, ground/foreground ownership, scaled bend, flip/UV, source immutability and retained material-height calibration. CPU geometry evidence.`);
