#!/usr/bin/env python3
"""Validate cumulative native deployment without granting Auto admission."""
from __future__ import annotations
import json, subprocess, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def read(path): return (ROOT/path).read_text(encoding='utf-8')
def need(value,label,errors):
    if not value: errors.append(label)

def main():
    errors=[]
    sw=read('sw.js'); manifest=json.loads(read('DEPLOYMENT_MANIFEST.json'))
    deploy=read('DEPLOY.md'); readme=read('README_WEBAPP.md')
    index=read('index.html'); webapp=read('webapp.js'); device=read('engine/webgpu_device.js')
    revision='small-machine-web-v1.2.3-r36'; assets='definitive-002-2'
    need(f"const CACHE = '{revision}'" in sw,'service worker must identify the cumulative r36 cache',errors)
    need(manifest.get('distribution_revision')==36,'distribution_revision must be 36',errors)
    need(manifest.get('service_worker_cache')==revision,'manifest/cache disagreement',errors)
    need(manifest.get('renderer_candidate')=='native-webgpu-definitive-completion-002','native candidate identity missing',errors)
    need(manifest.get('renderer_presentation_asset_revision')==assets,'native presentation revision missing',errors)
    need(manifest.get('webgpu_presentation_grade_default')=='Night','manifest/native Night default disagreement',errors)
    need(f'style.css?v={assets}' in sw and f'style.css?v={assets}' in index,'native graphics UI cache revision disagreement',errors)
    need("new Request(abs(p), {cache:'reload'})" in sw,'new offline cache must refetch changed core bytes',errors)
    need(manifest.get('auto_webgpu_enabled') is False,'Auto WebGPU must stay disabled',errors)
    need(manifest.get('release_disposition')=='Draft/HOLD','candidate must retain Draft/HOLD',errors)
    need("const AUTO_WEBGPU_ENABLED=false" in device,'source Auto admission gate changed',errors)
    for path in [f'engine/game.js?v={assets}',f'webapp.js?v={assets}']:
        need(path in sw and path in index,f'entry asset revision disagrees: {path}',errors)
    for name in ['webgl2_scene_adapter','webgpu_scene_presenter','backend_runtime','webgpu_gtao_native','webgpu_night_grade','webgpu_scene_effects','webgpu_atmosphere','webgpu_gbuffer','webgpu_foliage','webgpu_device','webgpu_water','webgpu_dark_bloom']:
        path=f'engine/{name}.js?v={assets}'
        need(path in sw and path in webapp,f'presentation import/cache disagrees: {path}',errors)
    for name in ['webgpu_gtao','webgpu_gtao_readback','webgpu_ssgi']:
        need(f'engine/{name}.js?v=' in sw and f'engine/{name}.js?v=' in webapp,f'optional producer missing from import/cache: {name}',errors)
    need(revision in deploy and revision in readme,'deployment/PWA docs must name current cache',errors)
    for old in ['small-machine-web-v1.2.3-r1','small-machine-web-v1.2.3-r30']:
        need(old not in deploy and old not in readme,f'stale live deployment identity: {old}',errors)
    run=subprocess.run(['node','-e',"const e=require('./engine/webgpu_scene_effects.js');console.log(JSON.stringify(e.normalizeOptions()))"],cwd=ROOT,capture_output=True,text=True)
    try:
        defaults=json.loads(run.stdout) if run.returncode==0 else {}
    except ValueError:
        defaults={}
    need(defaults=={'gtao':'Off','ssgi':'Off','waterLighting':False,'foliageLighting':False,'atmosphere':'Off','shadowEdges':'Soft','presentationGrade':'Night'},'optional effects must remain independent and opt-in; native Night/default shadow contract changed',errors)
    if errors:
        print('NATIVE DEPLOYMENT CONTRACT FAIL',file=sys.stderr)
        for error in errors: print(' -',error,file=sys.stderr)
        return 1
    print('NATIVE DEPLOYMENT CONTRACT PASS: r36 import/cache/manifest coherence, opt-in native effects, recorded native presentation defaults, Draft/HOLD and unchanged Auto gate')
    return 0
if __name__=='__main__': raise SystemExit(main())


