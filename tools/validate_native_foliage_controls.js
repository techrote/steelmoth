#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const F=require('../engine/webgpu_foliage.js'),Legacy=require('../engine/foliagefx.js');
let checks=0;const same=(a,b,label)=>{assert.deepEqual(a,b,label);checks++;};
const gitBlob=text=>{const bytes=Buffer.from(text,'utf8');return crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');};
// Historical no-actor shader blobs: base 2b6db8c1c2eae265be5ca911f35bbb3a500fca52,
// advanced d7ffae7e3afdfe42b82bd5566f2e545b841b889d. Completion002 adds
// the captured actor bend to both normal and displacement; uniform ABI is exact.
const BASE_WGSL="2ee0101dd5f97035d8169ad98ed82765e31f3154",ADVANCED_WGSL="01ffd3b66c5e8c4869dab1364aaea3c34435b8ba";
const ACCEPTED_PARAMS=[
  {
    "width": 960,
    "height": 540,
    "time": 97.01586666667079,
    "settings": {},
    "count": 20,
    "lightCount": 17,
    "debugMode": "final",
    "expectedHex": "c00300001c02000014000000110000002008c24214ae473f85eb513f6666663f0000803f9a99993e0000000003000000010000000000803f0000000000000000"
  },
  {
    "width": 960,
    "height": 540,
    "time": 97.01586666667079,
    "settings": {
      "foliageFX": true
    },
    "count": 20,
    "lightCount": 17,
    "debugMode": "final",
    "expectedHex": "c00300001c02000014000000110000002008c24214ae473f85eb513f6666663f0000803f9a99993e0000000003000000010000000000803f0000000000000000"
  },
  {
    "width": 640,
    "height": 360,
    "time": 0,
    "settings": {
      "foliageQuality": 2,
      "worldScale": 1.5,
      "ambient": 0.1
    },
    "count": 128,
    "lightCount": 4,
    "debugMode": "indirect",
    "expectedHex": "800200006801000080000000040000000000000014ae473f85eb513f6666663f0000803fcdcccc3d0800000002000000010000000000c03f0000000000000000"
  },
  {
    "width": 1280,
    "height": 720,
    "time": 22.5,
    "settings": {
      "foliageQuality": 1,
      "worldScale": 2.25,
      "foliageWindStrength": 2,
      "foliageBendAmount": 0.7,
      "foliageShadingStrength": 1.2
    },
    "count": 72,
    "lightCount": 17,
    "debugMode": "depth",
    "expectedHex": "00050000d002000048000000110000000000b4410000004085eb513f9a99993f3333333f9a99993e040000000100000001000000000010400000000000000000"
  },
  {
    "width": 64,
    "height": 48,
    "time": 5,
    "settings": {
      "foliageQuality": 0,
      "worldScale": 0.75,
      "lighting": false
    },
    "count": 4,
    "lightCount": 0,
    "debugMode": "classification",
    "expectedHex": "400000003000000004000000000000000000a04014ae473f85eb513f6666663f0000803f9a99993e0600000000000000000000000000403f0000000000000000"
  },
  {
    "width": 640,
    "height": 360,
    "time": 19,
    "settings": {
      "foliageFX": true,
      "advancedLighting": true,
      "indirectWeight": 0.4,
      "worldScale": 1,
      "foliageWindSpeed": 1.8,
      "ambient": 0.4
    },
    "count": 208,
    "lightCount": 50,
    "debugMode": "forward-support",
    "expectedHex": "8002000068010000d0000000110000000000984114ae473f6666e63f6666663f0000803fcdcccc3e0900000003000000010000000000803f0000000000000000"
  },
  {
    "width": 200,
    "height": 100,
    "time": 1.25,
    "settings": {
      "foliageWindStrength": 0,
      "foliageBendAmount": 0,
      "ambient": 0,
      "worldScale": 1.5
    },
    "count": 0,
    "lightCount": 2,
    "debugMode": "final",
    "expectedHex": "c80000006400000000000000020000000000a03f0000000085eb513f6666663f00000000000000000000000003000000010000000000c03f0000000000000000"
  }
];

same(gitBlob(F.WGSL),BASE_WGSL,'qualified native-unit base WGSL includes captured actor motion');
same(gitBlob(F.advancedFoliageWGSL()),ADVANCED_WGSL,'qualified SM702 shader shares captured actor motion');
for(const c of ACCEPTED_PARAMS){
  const actual=F.packParams(c.width,c.height,c.time,c.settings,c.count,c.lightCount,c.debugMode);
  same(Buffer.from(actual).toString('hex'),c.expectedHex,'accepted enabled/default parameter bytes remain exact');
}
const on={foliageFX:true,foliageQuality:3,foliageWindStrength:1.2,foliageWindSpeed:1.1,foliageInteractionStrength:1.7,foliageBendAmount:.8,worldScale:1.5,ambient:.1},off={...on,foliageFX:false};
const original=JSON.stringify(off),render=F.renderSettings(off);
same([render.foliageQuality,render.foliageWindStrength,render.foliageInteractionStrength,render.foliageBendAmount],[0,0,0,0],'animation Off selects only still render controls');
same(JSON.stringify(off),original,'render-only override never mutates graphics settings');
same(F.normalizeSettings(off).foliageQuality,3,'shared descriptor normalization retains authored quality');
same(F.renderSettings(on),F.normalizeSettings(on),'enabled rendering retains exact previous normalized controls');
const onBytes=F.packParams(960,540,7,on,20,3),offBytes=F.packParams(960,540,7,off,20,3),onWords=new Uint32Array(onBytes.buffer),offWords=new Uint32Array(offBytes.buffer);
for(let i=0;i<onWords.length;i++)if(![5,8,11].includes(i))same(offWords[i],onWords[i],'Off leaves non-animation uniform word '+i+' unchanged');
same([new Float32Array(offBytes.buffer)[5],new Float32Array(offBytes.buffer)[8],offWords[11]],[0,0,0],'actual render uniforms stop wind/bend and use quality0');
same(offWords[2],20,'render quality0 does not reduce uploaded geometry count');
const uniforms={},gl=new Proxy({getUniformLocation(_program,name){return name;}},{get(target,key){if(key in target)return target[key];return(...args)=>{if(String(key).startsWith('uniform'))uniforms[args[0]]=args.length===2?args[1]:args.slice(1);};}});
const actor={x:10,y:10,vx:1,vy:2,radius:24,strength:1,halfW:8,halfH:10};
const legacy={gl,quality:3,time:7,logicalWidth:640,logicalHeight:360,registry:{sourceSize:[128,128]},interactionField:{bounded:()=>[actor]}};
Legacy.FoliageFX.prototype._setUniforms.call(legacy,{},0,off,null,[100,100],{},{});
same([uniforms.uQuality,uniforms.uSourceCount,uniforms.uWindStrength,uniforms.uInteractionStrength,uniforms.uBendAmount],[0,0,0,0,0],'original WebGL2 uniform method confirms exact Off semantics');
Legacy.FoliageFX.prototype._setUniforms.call(legacy,{},0,on,null,[100,100],{},{});
same([uniforms.uQuality,uniforms.uSourceCount,uniforms.uWindStrength,uniforms.uInteractionStrength,uniforms.uBendAmount],[3,1,1.2,1.7,.8],'original WebGL2 retains enabled animation controls');
const manifest={source_size:[128,128],world_scale:.5,regions:{broad_leaf:[0,0,64,96]},roles:{foliage_pool:['broad_leaf']},region_meta:{}};
const authority=new F.FoliageFrameAuthority(manifest),descriptor={signature:'wet_relay|control-test',seed:9,clumps:[{x:100,y:120,radius:8,density:.8}]};
authority.setDescriptor(descriptor,on);const instances=authority.instances,geometry=F.packInstances(instances),signature=authority.signature;
same(instances.length>0,true,'real authored generator supplies geometry');
same(authority.setDescriptor(descriptor,off),false,'animation toggle does not rebuild descriptor geometry');
same(authority.instances===instances,true,'animation toggle retains original instance authority');
same(authority.quality,3,'instance authority retains authored quality3');
same(authority.signature,signature,'descriptor key is unchanged');
same(Buffer.from(F.packInstances(authority.instances)).toString('hex'),Buffer.from(geometry).toString('hex'),'every uploaded instance byte is preserved');
same(Math.abs(F.referenceBend(instances[0],123,off,[actor])),0,'CPU deformation reference also removes wind and interaction when Off');
const writes=[],pass={setPipeline(){},setBindGroup(){},dispatchWorkgroups(){},end(){}};
const device={queue:{writeBuffer(buffer,offset,data){writes.push(new Uint8Array(data));}},createBindGroup:()=>({})};
const p={device,label:'control-test',width:960,height:540,count:instances.length,paramBuffer:{},instanceBuffer:{},outputBuffer:{},_baseGroups:[],_layouts:[{}],pipeline:{},initialize(){return this;}};
F.WebGPUFoliagePass.prototype.encode.call(p,{beginComputePass:()=>pass},{lightBuffer:{},visibilityView:{},depthView:{},lightCount:3,worldScale:1.5},off,7,'final');
const encoded=new Float32Array(writes[0].buffer),encodedWords=new Uint32Array(writes[0].buffer);
same([encoded[5],encoded[8],encodedWords[11]],[0,0,0],'production encode does not lose the Off flag before packing');
same(encodedWords[2],instances.length,'production encode preserves actual instance count');
same(encoded[13],1.5,'production encode preserves native world scale');
console.log(JSON.stringify({ok:true,checks,boundary:'Original WebGL2 uniform behavior, actual authored foliage generation and production native encode/packing with mocked GPU. Existing uniform bytes match published668; actor motion is validated separately and does not expand the compute ABI. Physical GPU output remains a separate gate.'}));
