'use strict';
// Proves the candidate-pruning invariant; does not report GPU milliseconds.
const assert=require('assert');
const B=require('../engine/webgpu_dark_bloom.js');
let checks=0;const verify=(condition,message)=>{assert(condition,message);checks++;};
verify(B.BOUNDED_BLOOM_WGSL.includes('let maxRadius=i32(clamp(params.radii.w,0.0,8.0));'),'WGSL must derive its bounded loop from the packed maximum radius');
verify(B.BOUNDED_BLOOM_WGSL.includes('oy:i32=-maxRadius;oy<=maxRadius;oy++'),'vertical loop follows bounded radius');
verify(B.BOUNDED_BLOOM_WGSL.includes('ox:i32=-maxRadius;ox<=maxRadius;ox++'),'horizontal loop follows bounded radius');
verify(B.BOUNDED_BLOOM_WGSL.indexOf('if(distance<=0.0||distance>radius)')<B.BOUNDED_BLOOM_WGSL.indexOf('if(!low_core(s))'),'candidate rejects radius before source core fetch');
// Every legal tier and offset is checked. Rejecting an offset outside the
// square cannot remove any positive-radius contribution inside its circle.
for(let far=0;far<=8;far++)for(let mid=0;mid<=far;mid++)for(let near=0;near<=mid;near++){
  for(const radius of [near,mid,far])for(let y=-8;y<=8;y++)for(let x=-8;x<=8;x++){
    const mayContribute=Math.hypot(x,y)>0&&Math.hypot(x,y)<=radius;
    verify(!mayContribute||(Math.abs(x)<=far&&Math.abs(y)<=far),'pruning must preserve every legal nonzero contribution');
  }
}
function evaluate(field,width,height,settings,bounded){
  const out=new Float32Array(width*height);let visits=0,coreLookups=0;
  const radius=bounded?settings.farRadius:8;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    if(field[(y*width+x)*3+1])continue;let best=0;
    for(let oy=-radius;oy<=radius;oy++)for(let ox=-radius;ox<=radius;ox++){
      visits++;const xx=x+ox,yy=y+oy;if(xx<0||yy<0||xx>=width||yy>=height)continue;
      const i=(yy*width+xx)*3,tier=field[i];if(!tier)continue;if(!bounded){coreLookups++;if(!field[i+1])continue;}
      const tierRadius=[0,settings.nearRadius,settings.midRadius,settings.farRadius][tier];
      const distance=Math.hypot(ox,oy);if(distance<=0||distance>tierRadius)continue;if(bounded){coreLookups++;if(!field[i+1])continue;}
      if(Math.abs(field[(y*width+x)*3+2]-field[i+2])>settings.depthThreshold)continue;
      const strength=[0,settings.nearStrength,settings.midStrength,settings.farStrength][tier];
      best=Math.max(best,strength*(1-distance/(tierRadius+1)));
    }
    out[y*width+x]=best;
  }
  return{out,visits,coreLookups};
}
verify(B.bloomKernel('reference').code===B.BLOOM_WGSL,'reference kernel remains unchanged');
verify(B.bloomKernel('bounded').code===B.BOUNDED_BLOOM_WGSL,'bounded factory chooses only the reduced neighborhood kernel');
assert.throws(()=>B.bloomKernel('invalid'),/Unknown/);checks++;
const state={closed:false,_updating:false,kernelMode:'reference',bloomPipeline:{},invalidate(reason){this.reason=reason;}};
verify(B.WebGPUDarkBloom.prototype.setKernelMode.call(state,'bounded')&&state.bloomPipeline===null&&state.reason==='kernel-mode-change','mode switch invalidates only the reduced pipeline result');
state._updating=true;assert.throws(()=>B.WebGPUDarkBloom.prototype.setKernelMode.call(state,'reference'),/during an update/);checks++;
state._updating=false;state.closed=true;assert.throws(()=>B.WebGPUDarkBloom.prototype.setKernelMode.call(state,'reference'),/closed/);checks++;
let seed=731;function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
const comparisons=[];
for(const quality of ['Low','Medium','High','Ultra'])for(const [width,height]of [[19,11],[1,7],[7,1],[2,2]]){
  const settings=B.qualitySettings(quality),field=new Float32Array(width*height*3);
  for(let i=0;i<width*height;i++){field[i*3]=1+Math.floor(random()*3);field[i*3+1]=random()<.18?1:0;field[i*3+2]=random()<.5?.8:.3;}
  const reference=evaluate(field,width,height,settings,false),candidate=evaluate(field,width,height,settings,true);
  assert.deepStrictEqual(candidate.out,reference.out,'bounded neighborhood must retain exact float output for '+quality+' '+width+'x'+height);checks++;
  verify(candidate.coreLookups<=reference.coreLookups,'range-before-core never adds core sampling');
  comparisons.push({quality,width,height,referenceCandidateVisits:reference.visits,boundedCandidateVisits:candidate.visits,referenceCoreLookups:reference.coreLookups,boundedCoreLookups:candidate.coreLookups,outputIdentical:true});
}
const interior=Object.fromEntries(['Low','Medium','High','Ultra'].map(q=>{const r=B.qualitySettings(q).farRadius;return[q,{reference:289,bounded:(2*r+1)**2}];}));
verify(interior.Medium.bounded===81,'Medium work count is81 candidates with unchanged radius4');
verify(interior.Ultra.bounded===289,'Ultra retains the full accepted radius8');
console.log(JSON.stringify({ok:true,checks,interior,comparisons,evidenceBoundary:'Exact candidate/CPU value comparison only. No GPU timing, frame-budget, browser-compatibility or owner-acceptance claim.'}));
