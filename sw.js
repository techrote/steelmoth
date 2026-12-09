'use strict';
const CACHE = 'small-machine-web-v1.2.3-r35';
const CORE = [
  './index.html', './style.css?v=definitive-002-1', './webapp.js?v=definitive-002-1', './manifest.webmanifest',
  './engine/game.js?v=definitive-002-1', './engine/editor.js?v=1.2.3', './engine/foliagefx.js?v=1.2.3', './engine/surfacefx.js?v=1.2.3',
  './engine/render_transform.js?v=sm101-1', './engine/render_transform_integration.js?v=sm101-1',
  './engine/render_scene.js?v=sm100-1', './engine/render_transform_scene_adapter.js?v=sm101-1', './engine/webgl2_scene_adapter.js?v=definitive-002-1',
  './engine/webgpu_device.js?v=definitive-002-1', './engine/webgpu_resources.js?v=sm103-1', './engine/pseudo_depth.js?v=sm201-1',
  './engine/webgpu_gbuffer.js?v=definitive-002-1', './engine/webgpu_ownership.js?v=definitive-002-1', './engine/webgpu_depth_hierarchy.js?v=sm203-1', './engine/webgpu_lighting.js?v=sm204-1', './engine/webgpu_local_shadows.js?v=sm205-1', './engine/webgpu_transparent_fx.js?v=sm702-1', './engine/webgpu_post.js?v=sm207-1', './engine/webgpu_occluders.js?v=sm300-1', './engine/webgpu_clusters.js?v=sm301-1', './engine/webgpu_dominance.js?v=sm302-1', './engine/webgpu_dso.js?v=sm303-1', './engine/webgpu_dso_hierarchy.js?v=sm304-1', './engine/webgpu_dark_bloom.js?v=definitive-002-1', './engine/webgpu_dark_bloom_temporal.js?v=sm306-1', './engine/webgpu_visibility.js?v=sm307-1', './engine/webgpu_water.js?v=definitive-002-1', './engine/webgpu_foliage.js?v=definitive-002-1', './engine/webgpu_ordering.js?v=sm402-1', './engine/webgpu_editor_state.js?v=sm403-1', './engine/webgpu_scene_presenter.js?v=definitive-002-1', './engine/backend_runtime.js?v=definitive-002-1', './engine/webgpu_transition_state.js?v=sm404-1', './engine/webgpu_quality.js?v=sm501-1',
  './engine/webgpu_gtao.js?v=sm600-1', './engine/webgpu_gtao_stabilization.js?v=sm601-1', './engine/webgpu_gtao_readback.js?v=sm601-1',
  './engine/webgpu_gtao_native.js?v=definitive-002-1', './engine/webgpu_night_grade.js?v=definitive-002-1', './engine/webgpu_scene_effects.js?v=definitive-002-1', './engine/webgpu_atmosphere.js?v=definitive-002-1',
  './engine/webgpu_ssgi.js?v=sm603-1', './engine/webgpu_forward_lighting.js?v=sm702-1',
  './game_data/maps.json', './game_data/story.json', './game_data/sprites.json',
  './game_data/luts.json', './game_data/effects.json', './assets/generated/atlas.json'
];
const abs = p => new URL(p, self.registration.scope).href;
self.addEventListener('install', event => {event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE.map(p => new Request(abs(p), {cache:'reload'})))).then(() => self.skipWaiting()));});
self.addEventListener('activate', event => {event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('small-machine-web-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));});
self.addEventListener('fetch', event => {const req=event.request;if(req.method!=='GET')return;const url=new URL(req.url);if(url.origin!==self.location.origin)return;const isImage=/\.(?:png|webp|jpe?g)$/i.test(url.pathname);if(isImage){event.respondWith(caches.open(CACHE).then(async cache=>{const hit=await cache.match(req);if(hit)return hit;const res=await fetch(req);if(res.ok)cache.put(req,res.clone());return res;}));return;}event.respondWith(fetch(req).then(res=>{if(res.ok)caches.open(CACHE).then(cache=>cache.put(req,res.clone()));return res;}).catch(()=>caches.match(req).then(hit=>hit||(req.mode==='navigate'?caches.match(abs('./index.html')):undefined))));});


