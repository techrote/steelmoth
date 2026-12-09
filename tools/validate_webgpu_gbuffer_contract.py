#!/usr/bin/env python3
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
import json,re
ASSET_REVISION=json.loads((ROOT/'DEPLOYMENT_MANIFEST.json').read_text(encoding='utf-8'))['renderer_presentation_asset_revision']
assert isinstance(ASSET_REVISION,str) and re.fullmatch(r'[A-Za-z0-9._-]+',ASSET_REVISION), 'explicit safe presentation asset revision required'


def text(path):return (ROOT/path).read_text(encoding='utf-8')
def require(cond,msg):
    if not cond:raise SystemExit(f'FAIL: {msg}')

src=text('engine/webgpu_gbuffer.js')
webapp=text('webapp.js')
sw=text('sw.js')
doc=text('docs/WEBGPU_GBUFFER_SM200.md')
baseline=text('GBUFFER_LAYOUT.md')

for token in ["g0:'rgba8unorm'","g1:'rgba16float'","g2:'rgba16float'","objectId:'r32uint'","depth:'depth32float'","depthWriteEnabled:false","depthCompare:'always'","copyTextureToBuffer","getCompilationInfo","textureSample","alphaCutoff","DEBUG_MODES","buildSceneInstances","compatibilityHeightFactor"]:
    require(token in src,f'production G-buffer contract missing {token}')
for token in ['static','dynamic','foreground']:
    require(token in src,f'G-buffer category missing {token}')
require(f"engine/webgpu_gbuffer.js?v={ASSET_REVISION}" in webapp,'webapp does not register SM-200 module')
require(f"engine/webgpu_gbuffer.js?v={ASSET_REVISION}" in sw,'offline core does not include SM-200 module')
workflow_path=ROOT/'.github/workflows/verification.yml'
if workflow_path.is_file():
    workflow=workflow_path.read_text(encoding='utf-8')
    require('validate_webgpu_gbuffer_browser.py --require-webgpu' in workflow,'required real-WebGPU G-buffer browser gate missing')
    require('webgpu-gbuffer-browser.json' in workflow,'SM-200 browser evidence is not uploaded')
low=doc.lower()
for token in ['webgpu material-v2 g-buffer','rgba8unorm','rgba16float','r32uint','depth32float','sm-201','sm-202','object id','deterministic clear','0.12','0.88']:
    require(token in low,f'WEBGPU_GBUFFER_SM200.md missing contract phrase: {token}')
for token in ['G2.R is not final visibility depth','R = normalized local pseudo-height','G = metalness','B = material AO']:
    require(token in baseline,f'inherited G-buffer semantic missing: {token}')
print('SM-200 WebGPU G-buffer source contract: PASS')

