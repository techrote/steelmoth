#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Presenter=require('../engine/webgpu_scene_presenter.js');
const Water=require('../engine/webgpu_water.js');
const maps=JSON.parse(fs.readFileSync(path.join(__dirname,'../game_data/maps.json'),'utf8'));
let checks=0;
const equal=(actual,expected,label)=>{if(ArrayBuffer.isView(actual)&&ArrayBuffer.isView(expected)){const same=actual.constructor===expected.constructor&&actual.byteLength===expected.byteLength&&Buffer.from(actual.buffer,actual.byteOffset,actual.byteLength).equals(Buffer.from(expected.buffer,expected.byteOffset,expected.byteLength));assert.ok(same,label+' (typed-array bytes)');}else assert.deepEqual(actual,expected,label);checks++;};
const ok=(condition,label)=>{assert.ok(condition,label);checks++;};
const width=640,height=360,tile=16;
function authoredMask(tiles){
  const coverage=new Uint8Array(width*height),rgba=new Uint8ClampedArray(width*height*4);
  for(const [tx,ty] of tiles)for(let y=ty*tile;y<(ty+1)*tile;y++)for(let x=tx*tile;x<(tx+1)*tile;x++){
    const i=y*width+x;coverage[i]=1;rgba.fill(255,i*4,i*4+4);
  }
  return{coverage,rgba};
}
function fieldCoverage(field){
  const result=new Uint8Array(field.width*field.height);
  for(let i=0;i<result.length;i++)result[i]=field.rgba[i*4]>0?1:0;
  return result;
}
function updateFromCanvas(rgba,w,h,roomId='wet_relay',revision=7){
  const calls=[],reads=[];
  const source={waterMask:{width:w,height:h,getContext(kind){
    assert.equal(kind,'2d');
    return{getImageData(x,y,rw,rh){reads.push([x,y,rw,rh]);return{data:rgba};}};
  }},waterRevision:revision};
  const receiver={width:960,height:540,lastSourceRevision:{water:-1},game:{renderer:{webgpuPresentationSources:source}},water:{
    setMask(mask,mw,mh,options){calls.push({mask,mw,mh,options});this.field=Water.buildShoreField(mask,mw,mh);}
  }};
  Presenter.WebGPUScenePresenter.prototype._updateWaterField.call(receiver,roomId);
  return{receiver,source,calls,reads};
}
const wet=maps.rooms.wet_relay;
equal(wet.water.length,13,'actual Wet Relay fixture contains thirteen authored water tiles');
equal(Math.min(...wet.water.map(p=>p[1]))*tile,176,'Wet Relay water begins below the first quarter-height');
const wetData=authoredMask(wet.water),before=wetData.rgba.slice();
equal(wetData.coverage.reduce((a,b)=>a+b,0),3328,'actual Wet Relay authored wet area');
const submitted=updateFromCanvas(wetData.rgba,width,height);
equal(fieldCoverage(submitted.receiver.water.field),wetData.coverage,'ordinary presenter preserves every authored Wet Relay water pixel');
equal(submitted.calls[0].mask.length,width*height,'native producer receives one scalar byte per logical pixel');
ok(submitted.calls[0].mask instanceof Uint8Array,'coverage is a compact Uint8Array');
equal([submitted.calls[0].mw,submitted.calls[0].mh],[width,height],'logical water extent is unchanged at native raster scale1.5');
equal(submitted.calls[0].options,{roomId:'wet_relay',revision:'7'},'room/revision identity reaches the unchanged water producer');
equal(submitted.reads,[[0,0,width,height]],'all retained canvas pixels are read exactly once');
equal(wetData.rgba,before,'canvas image bytes are not modified');
equal(fieldCoverage(Water.buildShoreField(wetData.rgba,width,height)).reduce((a,b)=>a+b,0),0,'regression witness: old RGBA-as-scalar call erases the actual Wet Relay field');
Presenter.WebGPUScenePresenter.prototype._updateWaterField.call(submitted.receiver,'wet_relay');
equal(submitted.calls.length,1,'unchanged room mask revision avoids a redundant upload');
submitted.source.waterRevision=8;
wetData.rgba.fill(0,((11*tile)*width+17*tile)*4,((11*tile)*width+17*tile+1)*4);
Presenter.WebGPUScenePresenter.prototype._updateWaterField.call(submitted.receiver,'wet_relay');
equal(submitted.calls.length,2,'a revised authored mask uploads once');
equal(submitted.calls[1].mask[11*tile*width+17*tile],0,'new room/bridge coverage can remove a wet pixel');
equal(submitted.calls[1].options.revision,'8','new mask revision is forwarded');
const roomResults={};
for(const [name,room] of Object.entries(maps.rooms)){
  const authored=authoredMask(room.water||[]),actual=updateFromCanvas(authored.rgba,width,height,name,1);
  equal(fieldCoverage(actual.receiver.water.field),authored.coverage,name+': complete field coverage matches actual authored tiles');
  roomResults[name]={tiles:(room.water||[]).length,wetPixels:authored.coverage.reduce((a,b)=>a+b,0)};
}
const lastRow=new Uint8ClampedArray(8*12*4);lastRow.set([255,255,255,255],(11*8+6)*4);
const bottom=updateFromCanvas(lastRow,8,12,'below-first-quarter');
equal(bottom.calls[0].mask[11*8+6],1,'water in the final row remains in the final row');
equal(bottom.calls[0].mask.reduce((a,b)=>a+b,0),1,'late water pixel is neither dropped nor expanded');
const channelCases=new Uint8ClampedArray([
  255,255,255,0, 0,255,255,255, 20,255,255,255,
  255,255,255,20, 21,0,0,21, 255,255,255,255
]);
equal(Presenter.waterCoverageFromRGBA(channelCases,3,2),new Uint8Array([0,0,0,0,1,1]),'retained WebGL2 red-and-alpha threshold rejects non-water channel bytes');
equal(fieldCoverage(updateFromCanvas(channelCases,3,2,'channel-contract').receiver.water.field),new Uint8Array([0,0,0,0,1,1]),'the ordinary presenter applies the same channel rule before shore-field generation');
for(const [data,w,h] of [[null,1,1],[new Uint8Array(3),1,1],[new Uint8Array(8),1,1],[new Uint8Array(4),0,1],[new Uint8Array(4),1,0],[new Uint8Array(4),1.5,1]]){
  assert.throws(()=>Presenter.waterCoverageFromRGBA(data,w,h),RangeError,'malformed RGBA dimensions fail before upload');checks++;
}
console.log(JSON.stringify({schema:'steelmoth-sm505-water-coverage/v1',ok:true,checks,roomResults,boundary:'Actual authored campaign masks through the production presenter conversion and production shore-field builder. CPU/canvas-boundary regression; GPU upload/alignment and visible water require the ordinary browser coverage observer.'}));
