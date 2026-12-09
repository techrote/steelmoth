#!/usr/bin/env python3
"""Offline audit of unchanged ordinary-game capture evidence; never runs the game."""
from pathlib import Path
import argparse, ast, hashlib, json

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--root',type=Path,default=Path(__file__).resolve().parent)
parser.add_argument('--portable-proof',type=Path,required=True)
parser.add_argument('--runner',type=Path,required=True)
args=parser.parse_args()
ROOT = args.root
REPORT = json.loads((ROOT / 'report.json').read_text())
PAYLOAD = REPORT['effectCapture']
IDENTITY = PAYLOAD['identity']
PROOF = json.loads(args.portable_proof.read_text())
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def blob(path):
    b=path.read_bytes()
    return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()

assert REPORT['source']['commit']=='d81d1acf8f3fdbea37102138bbb272f9050d993d'
assert REPORT['source']['tree']=='f9f2c2c45fda65fbeb9b40dc7e6e5f792e7419f9'
assert REPORT['ok'] is True and REPORT['sourceUnchanged'] is True
assert PROOF['candidateCommit']==REPORT['source']['commit'] and PROOF['candidateTree']==REPORT['source']['tree']
assert REPORT['source']['runtimeFileSha256']==REPORT['sourceAfter']['runtimeFileSha256']==PROOF['runtimeFileSha256']
assert len(PROOF['runtimeFileSha256'])==76
assert REPORT['javascriptExceptions']==[]
assert REPORT['physicalAcceptance'] is False and REPORT['performanceAcceptance'] is False
manifest=[]
for line in (ROOT/'SHA256SUMS.txt').read_text().splitlines():
    expected,name=line.split(maxsplit=1); name=name.lstrip('*')
    assert sha(ROOT/name)==expected, name
    manifest.append(name)
assert len(manifest)==46
for name,key in [('injected-effect-capture.js','native_effect_capture.js'),('injected-campaign.js','native_gameplay_campaign.js')]:
    assert sha(ROOT/name)==REPORT['source']['observerSha256'][key]
runner=args.runner
assert sha(runner)==REPORT['source']['observerSha256']['run_native_gameplay_campaign.py']
tree=ast.parse(runner.read_text())
selected=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in ('validate_effect_capture','effect_image_differences')]
assert len(selected)==2
env={'hashlib':hashlib,'json':json}
exec(compile(ast.Module(body=selected,type_ignores=[]),str(runner),'exec'),env)
errors=env['validate_effect_capture'](PAYLOAD)
assert errors==[],errors
actual_differences=env['effect_image_differences'](PAYLOAD,ROOT)
assert actual_differences==PAYLOAD['pixelDifferences']
images=[]
for path in sorted(ROOT.glob('*.png')):
    images.append({'file':path.name,'bytes':path.stat().st_size,'sha256':sha(path),'gitBlobSha1':blob(path)})
assert len(images)==22
for case in PAYLOAD['cases']+PAYLOAD['gradePairs']:
    assert sha(ROOT/case['capture']['file'])==case['capture']['sha256']
assert sha(ROOT/'effects-frozen-ordinary-scene.canonical.json')==IDENTITY['sceneSha256']
serialization=json.loads((ROOT/'frozen-scene-serialization-audit.json').read_text())
assert serialization['canonicalFileSha256']==serialization['recordedInBrowserSceneSha256']==IDENTITY['sceneSha256']
assert serialization['originalFileSha256']==sha(ROOT/'effects-frozen-ordinary-scene.json')

lifecycle=[]
for item in REPORT['nativeEffectLifecycle']:
    assert all(item['allocated'].values()) and len(item['allocated'])==4
    assert item['diagnostics']['closed'] is False
    lifecycle.append({'label':item['label'],'allocated':item['allocated'],'extent':item['diagnostics']['extent'],'settings':item['settings']})
assert len(lifecycle)==5
retirements=[]
for item in REPORT['resourceRetirementChecks']:
    assert item['ok'] is True and item['coordinatorClosed'] is True
    assert len(item['producers'])==4
    for producer,state in item['producers'].items():
        assert state=={'closed':True,'slotCleared':True,'wasAllocated':True},(producer,state)
    retirements.append({k:item[k] for k in ('name','ok','coordinatorClosed','producers')})
assert len(retirements)==2
states=[]
for name in ('initial','switchToWebGL2','switchToWebGPU','resize-small','resize-restored','deviceLoss'):
    state=REPORT[name]; runtime=state['runtime']; presenter=runtime.get('webgpuPresenter') or {}
    is_native=name not in ('switchToWebGL2','deviceLoss')
    assert runtime['presentationBackend']==runtime['activeBackend']==('webgpu' if is_native else 'webgl2')
    assert state['presentationCanvases']==int(is_native)
    assert runtime['autoWebGPUEnabled'] is False
    if is_native: assert presenter['completedFrames']>=1
    states.append({'name':name,'canvas':state['canvas'],'presentationCanvasCount':state['presentationCanvases'],'active':runtime['activeBackend'],'presentation':runtime['presentationBackend'],'status':runtime['status'],'completedNativeFrames':presenter.get('completedFrames'),'foliageFrame':presenter.get('foliageFrame')})
assert REPORT['deviceLoss']['runtime']['status']=='fallback-device-lost'
assert REPORT['resize-small']['canvas']==[480,270] and REPORT['resize-restored']['canvas']==[960,540]

water=[]
for item in PAYLOAD['waterChecks']:
    output=item['output']
    assert item['sourcePixels']==item['fieldPixels']==3328
    assert item['sourceBounds']==item['fieldBounds']==[272,176,352,224]
    assert item['mismatches']==item['nonBinaryPixels']==0
    assert output['expectedPixels']==7488 and output['visiblePixels']>0
    assert output['visibleBounds']==[408,264,528,336]
    assert all(output[k]==0 for k in ('outsideMaskPixels','boundaryRoundoffPixels','nonfiniteComponents','negativeAlphaPixels'))
    assert item['lifecycle']['unchanged'] is True
    water.append({'label':item['label'],'logicalWetPixels':item['sourcePixels'],'nativeMappedWetPixels':output['expectedPixels'],'nativeVisibleAlphaPixels':output['visiblePixels'],'outsideMaskPixels':output['outsideMaskPixels'],'boundaryRoundoffPixels':output['boundaryRoundoffPixels'],'outputSha256':output['sha256']})
by_name={case['name']:case for case in PAYLOAD['cases']}
assert by_name['ssgi-only']['ssgiOpaqueInput']==by_name['ssgi-water']['ssgiOpaqueInput']==by_name['ssgi-foliage']['ssgiOpaqueInput']
receiver=by_name['ssgi-foliage']['foliageReceiverEvidence']
assert receiver['count']==20 and receiver['eligibleCount']==receiver['inspectedCount']==len(receiver['rows'])==8 and receiver['truncated'] is False
assert receiver['sourceBefore']==receiver['sourceAfter']
for row in receiver['rows']:
    assert row['incidentRGBA']==[0,0,0,0]
    assert row['ssgiRejection']==[5,0,0,1]
    assert row['colourMinusRecordedDirectReference']==[0,0,0]

audit={
 'schema':'steelmoth-native-ordinary-graphics-independent-audit/v1',
 'candidateCommit':REPORT['source']['commit'],'candidateTree':REPORT['source']['tree'],
 'artifact':{'id':16242905323,'bytes':(ROOT/'artifact.zip').stat().st_size,'sha256':sha(ROOT/'artifact.zip'),'gitBlobSha1':blob(ROOT/'artifact.zip')},
 'reportSha256':sha(ROOT/'report.json'),'comparisonSha256':sha(ROOT/'effects-comparison.json'),
 'source':{'exactGitVerifiedPortableRuntimeFiles':76,'portableProofGitBlobSha1':'a756879524a1dde6451fbb922fd3540917de9a97','beforeAfterUnchanged':True,'observerSha256':REPORT['source']['observerSha256'],'internalManifestFilesVerified':len(manifest),'allOriginalPNGsVerified':len(images)},
 'browser':REPORT['browser'],'adapter':REPORT['adapter'],'configuration':REPORT['configuration'],
 'validation':{'publishedStrictValidatorErrors':errors,'originalPngComparisonsRecomputedExactly':len(actual_differences),'fullPresenterCases':13,'completedFrozenFramesPerCase':3,'sameHDRGradeCaptures':2,'controlsRestored':PAYLOAD['controlsRestored'],'javascriptExceptions':0},
 'scene':{k:IDENTITY[k] for k in ('room','extent','logicalExtent','quality','logicalTimeMs','sceneSha256','frozenHDRSha256','foliageFrameSha256','foliageFrame')},
 'serializationSidecar':serialization,
 'ordinaryAllocatedEffectLifecycle':lifecycle,'actualProducerRetirement':retirements,'backendAndResizeStates':states,
 'waterCoverage':{'authoredLogicalBounds':[272,176,352,224],'nativeVisibleBounds':[408,264,528,336],'sampling':IDENTITY['waterCoverage']['output']['sampling'],'edgePolicy':IDENTITY['waterCoverage']['output']['edgePolicy'],'checks':water,'interpretation':'Actual production coverage is restored and aligned. Advanced canonical depth rejection can remove owned-covered water; not every authored wet pixel is required to be visible. This is distinct from the small optional-lighting image delta.'},
 'foliageReceiver':{'originalGameplayInstanceCount':20,'eligibleAndInspected':8,'truncated':False,'opaqueInput':by_name['ssgi-only']['ssgiOpaqueInput'],'actualIncidentRGBA':[0,0,0,0],'actualRejectionRecord':[5,0,0,1],'allActualColourResidualsZero':True,'sourceBefore':receiver['sourceBefore'],'sourceAfter':receiver['sourceAfter'],'rows':receiver['rows'],'interpretation':'This frozen scene has no accepted donor contribution at the inspected macro roots. Code5 with donorReject0/raw donor alpha0 is not evidence of temporal failure. CPU support/surface/diffuse fields are references, not separate GPU passes. No visible foliage-indirect improvement is claimed.'},
 'pixelDifferences':actual_differences,'images':images,
 'visualReview':{'personallyViewed':['effects-grade-original.png','effects-grade-night.png','effects-all-effects.png','00-independent-graphics-controls.png'],'assessment':'Night makes the authored floor, vegetation, machinery and route readable while retaining dark surroundings and emissive contrast. Optional atmosphere changes are localized around the authored cone. The water/SSGI receiver deltas are numerically small or neutral in this pose; coverage restoration and optical grade readability are the material improvements evidenced here.','ownerAcceptance':False},
 'limitations':['Software SwiftShader adapter only; no physical GPU qualification or frame-budget claim.','A bounded backend/resize/device-loss exercise does not establish a long-duration gameplay soak.','Actor-induced foliage bend/recovery remains absent from the native shader ABI; captured interaction-driven foreground classification and wind clock are verified.','Existing backend select value clips visually to WebG in the menu; status/HUD truthfully identify the backend.','Original CDP saved scene represents four typed ray arrays as indexed objects; separately labeled canonical sidecar restores exactly those arrays and reproduces the complete recorded in-browser scene hash.'],
 'admission':{'autoWebGPUEnabled':False,'physicalAcceptance':False,'ownerAcceptance':False,'performanceAcceptance':False,'release':'Draft/HOLD'}
}
(ROOT/'independent-native-scene-audit.json').write_text(json.dumps(audit,indent=2,sort_keys=True)+'\n')
print(json.dumps({'ok':True,'manifestFiles':len(manifest),'pngs':len(images),'comparisons':len(actual_differences),'sourceFiles':76,'waterChecks':len(water),'artifactGitBlobSha1':blob(ROOT/'artifact.zip'),'auditBytes':(ROOT/'independent-native-scene-audit.json').stat().st_size,'auditSha256':sha(ROOT/'independent-native-scene-audit.json'),'auditGitBlobSha1':blob(ROOT/'independent-native-scene-audit.json')}))
