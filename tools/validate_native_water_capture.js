'use strict';
const assert=require('node:assert/strict');
const C=require('./native_effect_capture.js');
let checks=0;const same=(a,b,label)=>{assert.deepEqual(a,b,label);checks++;},ok=(x,label)=>{assert.ok(x,label);checks++;};
const width=8,height=12,rgba=new Uint8ClampedArray(width*height*4),field=new Uint8Array(rgba.length);
rgba.set([255,255,255,255],(11*width+6)*4);field[(11*width+6)*4]=255;
const original=rgba.slice(),a=C.waterCoverageReference(rgba,field,width,height);
same(a.summary,{logicalExtent:[8,12],sourcePixels:1,fieldPixels:1,mismatches:0,nonBinaryPixels:0,sourceBounds:[6,11,7,12],fieldBounds:[6,11,7,12],firstMismatches:[]},'late authored water keeps exact logical alignment');
same(rgba,original,'coverage observation does not mutate canvas pixels');
const oldField=new Uint8Array(field.length);for(let i=0;i<width*height;i++)oldField[i*4]=rgba[i]?255:0;
const missing=C.waterCoverageReference(rgba,oldField,width,height);
same([missing.summary.sourcePixels,missing.summary.fieldPixels,missing.summary.mismatches],[1,0,1],'former RGBA-as-scalar topology is rejected');
const shifted=field.slice();shifted[(11*width+6)*4]=0;shifted[(10*width+6)*4]=255;
same(C.waterCoverageReference(rgba,shifted,width,height).summary.mismatches,2,'same count shifted to wrong row is rejected');
const channels=new Uint8ClampedArray([255,255,255,0,0,255,255,255,20,0,0,255,255,0,0,20,21,0,0,21,255,255,255,255]);
const channelField=new Uint8Array(24);channelField[16]=channelField[20]=255;
same(Array.from(C.waterCoverageReference(channels,channelField,3,2).sourceMask),[0,0,0,0,1,1],'actual retained red-and-alpha threshold, not RGB or alpha alone');
const nonBinary=field.slice();nonBinary[(11*width+6)*4]=127;
same(C.waterCoverageReference(rgba,nonBinary,width,height).summary.nonBinaryPixels,1,'shore coverage is required to be binary');
assert.throws(()=>C.waterCoverageReference(rgba,field.slice(1),width,height));checks++;
const nativeW=12,nativeH=18,output=new Uint8Array(nativeW*nativeH*8),dv=new DataView(output.buffer);
dv.setUint16((17*nativeW+9)*8+6,0x3400,true);dv.setUint16((17*nativeW+10)*8+6,0x3400,true);
const rendered=C.waterOutputCoverage(output,nativeW,nativeH,a.sourceMask,width,height);
same([rendered.visiblePixels,rendered.outsideMaskPixels,rendered.boundaryRoundoffPixels,rendered.visibleBounds],[2,0,0,[9,17,11,18]],'native1.5x production-output alpha is spatially aligned');
const leaked=output.slice();new DataView(leaked.buffer).setUint16((2*nativeW+2)*8+6,0x3400,true);
same(C.waterOutputCoverage(leaked,nativeW,nativeH,a.sourceMask,width,height).outsideMaskPixels,1,'a remote visible water pixel is rejected');
const neighbor=output.slice();new DataView(neighbor.buffer).setUint16((17*nativeW+8)*8+6,0x3400,true);
same(C.waterOutputCoverage(neighbor,nativeW,nativeH,a.sourceMask,width,height).outsideMaskPixels,1,'nearest sampling admits no blanket neighboring-texel or bilinear padding');
const edgeMask=new Uint8Array(a.sourceMask.length);edgeMask[11*width+5]=1;
const edgeOutput=new Uint8Array(output.length);new DataView(edgeOutput.buffer).setUint16((17*nativeW+9)*8+6,0x3400,true);
const edge=C.waterOutputCoverage(edgeOutput,nativeW,nativeH,edgeMask,width,height);
same([edge.boundaryRoundoffPixels,edge.outsideMaskPixels],[1,0],'only the exact float32 texel-boundary ambiguity is counted separately');
const invalid=output.slice();new DataView(invalid.buffer).setUint16(0,0x7c00,true);
same(C.waterOutputCoverage(invalid,nativeW,nativeH,a.sourceMask,width,height).nonfiniteComponents,1,'nonfinite production channels are rejected');
const negative=output.slice();new DataView(negative.buffer).setUint16((17*nativeW+9)*8+6,0xb400,true);
same(C.waterOutputCoverage(negative,nativeW,nativeH,a.sourceMask,width,height).negativeAlphaPixels,1,'negative alpha cannot masquerade as visible coverage');
function captureMock({failMap=false,zero=false,mutate=null}={}){
  const bpr=256,padded=new Uint8Array(bpr*nativeH);if(!zero)for(let y=0;y<nativeH;y++)padded.set(output.subarray(y*nativeW*8,(y+1)*nativeW*8),y*bpr);
  const events=[];let destroyCount=0;
  const buffer={async mapAsync(){events.push('map');if(failMap)throw new Error('injected map failure');mutate?.({p,water,canvas,texture});},getMappedRange:()=>padded.buffer,unmap(){events.push('unmap');},destroy(){destroyCount++;}};
  const texture={format:'rgba16float',width:nativeW,height:nativeH};
  const water={fieldCpu:field,fieldWidth:width,fieldHeight:height,fieldRoomId:'wet_relay',fieldRevision:'wet_relay|7|8x12',fieldUploadCount:1,renderCount:3,valid:true,outputTexture:()=>texture};
  const p={width:nativeW,height:nativeH,water,completedFrames:3,submittedFrames:3,rendering:false,waitingForGPU:false,device:{createBuffer(options){ok((options.usage&9)===9,'only observer MAP_READ/COPY_DST allocation');return buffer;},createCommandEncoder(){return{copyTextureToBuffer(source,dest,extent){same(source.texture,texture,'copy uses existing production output texture');same(extent,{width:nativeW,height:nativeH},'copy keeps exact native extent');},finish:()=>({})};}},queue:{submit(){events.push('submit');}}};
  const canvas={width,height,getContext(){return{getImageData(){return{data:rgba};}};}};
  const c=Object.create(C.NativeEffectCapture.prototype);Object.assign(c,{presenter:p,campaign:{game:{renderer:{webgpuPresentationSources:{waterMask:canvas}}}},frozenScene:{frame:{roomId:'wet_relay'}},report:{},stage:label=>events.push(label),assertHeld:()=>events.push('held')});
  return{capture:c,events,destroys:()=>destroyCount};
}
globalThis.GPUBufferUsage={MAP_READ:1,COPY_DST:8};globalThis.GPUMapMode={READ:1};
(async()=>{
  const complete=captureMock(),result=await complete.capture.waterCoverage('real-output-contract');
  same(result.output.visiblePixels,2,'successful observer records actual copied alpha');same(complete.destroys(),1,'successful observer releases readback buffer');
  const failing=captureMock({failMap:true});await assert.rejects(failing.capture.waterCoverage('map-failure'),/injected map failure/);checks++;same(failing.destroys(),1,'map failure releases readback buffer');
  const dry=captureMock({zero:true});await assert.rejects(dry.capture.waterCoverage('dry-wet-room'),/fully transparent/);checks++;same(dry.destroys(),1,'fully transparent Wet Relay fails without retaining observer resources');
  for(const [label,mutate] of Object.entries({
    rerender:({water})=>water.renderCount++,fieldReplace:({water})=>water.fieldCpu=water.fieldCpu.slice(),
    invalidate:({water})=>water._lifecycle=(water._lifecycle||0)+1,
    reset:({water})=>water.registry={},canvasRevision:({p})=>p.water.fieldRevision+='-changed',
    resized:({p})=>p.width++,closed:({water})=>water._closed=true,
    reupload:({water})=>water.fieldUploadCount++,outputReplace:({water,texture})=>water.outputTexture=()=>({...texture})
  })){
    const changed=captureMock({mutate});await assert.rejects(changed.capture.waterCoverage(label),/production water\/frame changed/);checks++;
    same(changed.destroys(),1,label+' cannot retain observer buffer after a stale read');
  }
  console.log(JSON.stringify({ok:true,checks,boundary:'CPU observer contracts and fault-injected readback cleanup; real water coverage still requires actual browser output.'}));
})().catch(error=>{console.error(error.stack);process.exitCode=1;});

