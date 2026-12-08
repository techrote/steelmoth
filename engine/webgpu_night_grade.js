'use strict';

(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.SteelMothWebGPUNightGrade=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const SCHEMA='steelmoth-webgpu-night-grade/v1';
  const MODES=Object.freeze(['Original','Night']);
  const finite=(value,fallback)=>Number.isFinite(Number(value))?Number(value):fallback;
  function apply(settings={},mode='Original'){
    if(!MODES.includes(mode))throw new RangeError('unknown native presentation grade: '+mode);
    const result={...settings};
    if(mode==='Night'){
      // The inherited gamma-era toe subtracts .10 from linear scene radiance,
      // then contrast 1.12 clips another ~.034. At initial ambient .10 this
      // eliminates ambient-only materials. A neutral toe retains their real
      // radiance; it adds no ambient energy and keeps true black at zero.
      result.shadowLift=Math.max(0,finite(settings.shadowLift,-.10));
      result.contrast=Math.min(1,finite(settings.contrast,1.12));
    }
    return result;
  }
  function diagnostics(settings={},mode='Original'){
    const effective=apply(settings,mode);
    return{schema:SCHEMA,mode,authored:{shadowLift:finite(settings.shadowLift,-.10),contrast:finite(settings.contrast,1.12)},
      effective:{shadowLift:finite(effective.shadowLift,-.10),contrast:finite(effective.contrast,1.12)},
      policy:'Native post only; Night neutralizes negative shadow lift and contrast above one. Other authored controls and all WebGL2 settings remain unchanged.',
      addsSceneLight:false,raisesTrueBlack:false};
  }
  return{SCHEMA,MODES,apply,diagnostics};
});
