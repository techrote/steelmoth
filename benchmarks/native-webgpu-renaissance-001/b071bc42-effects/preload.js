'use strict';
globalThis.__smNativeCampaignErrors=[];
for(const event of ['error','unhandledrejection'])addEventListener(event,e=>{
  if(__smNativeCampaignErrors.length<64)__smNativeCampaignErrors.push({type:event,message:String(e.error?.stack||e.reason?.stack||e.reason||e.message||'unknown')});
});
// Cosmetic random choices receive a reproducible seed. Gameplay methods, maps,
// objectives, physics, time APIs and renderer source remain the ordinary game.
(()=>{let seed=1397572098;Math.random=()=>{seed=(seed+0x6D2B79F5)|0;let x=seed;x=Math.imul(x^(x>>>15),x|1);x^=x+Math.imul(x^(x>>>7),x|61);return((x^(x>>>14))>>>0)/4294967296}})();
// Remove only the ornamental two-pixel frame margin for an exact requested
// framebuffer extent. No scene, material, game data or quality values change.
addEventListener('DOMContentLoaded',()=>{
  const style=document.createElement('style');style.id='native-campaign-extent';
  style.textContent='#app{padding:0!important}#frame{border:0!important;width:100vw!important;height:100vh!important;aspect-ratio:auto!important}';
  document.head.append(style);
},{once:true});
