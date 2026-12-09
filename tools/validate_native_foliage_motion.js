'use strict';
const assert=require('node:assert/strict');
const F=require('../engine/webgpu_foliage.js'),P=require('../engine/webgpu_scene_presenter.js'),Legacy=require('../engine/foliagefx.js');
let checks=0;const near=(a,b,label)=>{assert.ok(Math.abs(a-b)<1e-6,label+': '+a+' vs '+b);checks++;},check=(x,label)=>{assert.ok(x,label);checks++;};
const plant={category:'BROAD_LEAF',x:10,rootY:0,w:12,h:16,bendScale:1,rootCutoff:.35,bendExponent:1.6,interactionScale:1,stiffness:8,damping:.8,uv:[.1,.2,.3,.8],flags:0};
const actor={x:0,y:0,vx:0,vy:0,radius:20,strength:1,halfW:8,halfH:10,recoveryA:{x:0,y:0,age:99,strength:0},recoveryB:{x:0,y:0,age:99,strength:0}};
const cfg={foliageWindStrength:0,foliageQuality:3,foliageInteractionStrength:1};
const before=JSON.stringify({plant,actor,cfg});
near(F.interactionBend(plant,[actor],cfg),1.3,'half-radius stationary contact');
near(F.referenceBend(plant,0,cfg,[actor]),1.3,'normal/reference use the actor displacement');
near(F.interactionBend({...plant,x:-10},[{...actor,vx:100}],cfg),(-.5+.72)*2.6,'directional moving wake includes segment behind actor');
const recover={...actor,x:200,recoveryA:{x:0,y:0,age:.25,strength:1}};
const early=F.interactionBend(plant,[recover],cfg);recover.recoveryA.age=1.25;const late=F.interactionBend(plant,[recover],cfg);
check(early>late&&late>0,'departed actor leaves finite decaying wake');near(late/early,Legacy.interactionDecay(1,8,.8),'recovery matches original authored stiffness/damping');
const rigid={...plant,stiffness:16,damping:.8};check(F.interactionBend(rigid,[recover],cfg)<late,'stiffer original profile recovers faster');
near(F.interactionBend(plant,[actor],{...cfg,foliageFX:false}),0,'Animation Off removes all motion');
near(F.interactionBend(plant,[actor],{...cfg,foliageInteractionStrength:0}),0,'interaction control independently neutral');
for(const scale of [.5,1,1.5,2,3,4]){
 const instance=P.scaleFoliageInstances([plant],{x:scale,y:scale,uniform:scale})[0];
 near(F.interactionBend(instance,[actor],{...cfg,worldScale:scale}),1.3,'input actor displacement stays authored at scale '+scale);
 const packed=new Float32Array(F.packInstances([instance],{sources:[actor],settings:cfg}).buffer);
 near(packed[18],1.3,'spare input word transports actual actor motion');
}
check(F.packInstances([plant]).byteLength===80,'bounded compute input ABI unchanged');
const sources=Array.from({length:9},(_,i)=>({...actor,x:i===8?-1000:0,strength:i===8?4:1}));
near(F.interactionBend(plant,sources,cfg),F.interactionBend(plant,sources.slice(0,8),cfg),'source cap remains eight');
check(JSON.stringify({plant,actor,cfg})===before,'input gameplay snapshot is untouched');
const context={api:{Foliage:F}};
const raster=P.WebGPUScenePresenter.prototype._packFoliageRaster.call(context,[plant],cfg);
check(raster.byteLength===48,'raster descriptor carries only rooted shape profile');
near(raster[8],plant.rootCutoff,'root cutoff transported');near(raster[9],plant.bendExponent,'authored exponent transported');
const mirrored=P.WebGPUScenePresenter.prototype._packFoliageRaster.call(context,[{...plant,flip:true}],cfg);check(mirrored[11]===1&&raster[11]===0,'authored atlas flip preserved');
for(const q of [0,1,2,3]){near(F.rootedWeight(0,plant,q),0,'exact root lock');near(F.rootedWeight(.25,plant,q),0,'lower band remains rooted');near(F.rootedWeight(1,plant,q),q===0?0:1,'tip follows explicit quality');}
const cone={type:'cone',position:[0,0,22],radius:90,intensity:1,color:[1,1,1],direction:[1,0],innerCos:.97,outerCos:.88};
const lightSettings={...cfg,ambient:0,lighting:true};
const toward=F.shadeFoliageReference(plant,[cone],{},lightSettings),away=F.shadeFoliageReference(plant,[{...cone,direction:[-1,0]}],{},lightSettings);
check(toward.illumination>0&&away.illumination===0,'canonical cone turns off outside its actual angle');
near(F.shadeFoliageReference({...plant,x:100},[cone],{},lightSettings).illumination,0,'canonical cone range is bounded');
for(const category of Object.keys(F.PALETTE)){
 const instance={...plant,category},palette=F.PALETTE[category],albedo=[.08,.22,.12];
 const response=F.texturedColorReference(instance,palette.map(v=>v*.4),albedo);
 response.forEach((v,k)=>near(v,albedo[k]*.4,'atlas diffuse enters once for '+category));
 const withGI=F.texturedColorReference(instance,palette.map((v,k)=>v*(.4+[.03,.02,.01][k])),albedo);
 withGI.forEach((v,k)=>near(v-response[k],albedo[k]*[.03,.02,.01][k],'actual atlas albedo modulates bounded incident for '+category));
 const black=F.texturedColorReference(instance,[0,0,0],albedo);check(black.every(v=>v===0),'no synthetic illumination for '+category);
}
console.log(JSON.stringify({ok:true,checks,boundary:'Original wake and recovery semantics, real immutable pack/raster descriptors; actual WGSL/readback and moving-game captures are separate gates.'}));
