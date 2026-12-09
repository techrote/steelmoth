#!/usr/bin/env python3
"""Read-only final ordinary-presentation and SM-505 observer artifact audit."""
from __future__ import annotations
import argparse, hashlib, json, math, re, struct, subprocess
from pathlib import Path

def digest(b): return hashlib.sha256(b).hexdigest()
def git_blob(b): return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
def identity(path):
    b=path.read_bytes()
    return {'file':path.name,'bytes':len(b),'sha256':digest(b),'gitBlobSha1':git_blob(b)}
def data_dir(root,filename):
    root=Path(root)
    if (root/filename).is_file():return root
    if (root/'data'/filename).is_file():return root/'data'
    raise AssertionError('artifact report is missing: '+str(root/filename))
def png_identity(path):
    b=path.read_bytes()
    assert b[:8]==b'\x89PNG\r\n\x1a\n' and len(b)>=24
    w,h=struct.unpack('>II',b[16:24]);assert 0<w<=16384 and 0<h<=16384
    return {**identity(path),'width':w,'height':h}
def archive_identity(root):
    for path in (root/'artifact.zip',root.parent/'artifact.zip'):
        if path.is_file():return identity(path)
    return None
def browser_events(report):
    errors=[];warnings=[]
    events=report.get('browserEvents') or []
    for item in events:
        params=item.get('params') or {}
        if item.get('method')=='Log.entryAdded':
            entry=params.get('entry') or {};level=entry.get('level')
            if level=='error':errors.append(item)
            elif level=='warning':
                text=str(entry.get('text',''))
                warnings.append({'classification':'canvas2d-readback-performance-hint' if 'willReadFrequently' in text else 'other-warning','event':item})
        elif item.get('method')=='Runtime.consoleAPICalled' and params.get('type')=='error':
            errors.append(item)
    return {'count':len(events),'errorCount':len(errors),'errors':errors,'warnings':warnings,'allEvents':events}

def verify_source(source_root,source_ref,proof):
    assert re.fullmatch('[0-9a-f]{40}',source_ref)
    def git(*args):return subprocess.check_output(['git','-C',str(source_root),*args],stderr=subprocess.STDOUT)
    source_tree=git('rev-parse',source_ref+'^{tree}').decode().strip()
    assert proof['candidateCommit']==source_ref and proof['candidateTree']==source_tree
    expected=proof['runtimeFileSha256'];assert len(expected)==76
    assert proof['runtimeFileCount']==76 and proof['sourceFileCount']==84
    for name,sha in expected.items():
        b=git('show',source_ref+':'+name)
        assert digest(b)==sha,name
        assert git_blob(b)==proof['gitBlobSha1'][name],name
    observer='tools/validate_sm505_presentation_browser.py'
    observer_bytes=git('show',source_ref+':'+observer)
    assert git_blob(observer_bytes)=='b9366418e61b100d6c45f5f230ebab6c09a24eda'
    return {'candidateCommit':source_ref,'candidateTree':source_tree,
            'diagnosticCheckoutCommit':git('rev-parse','HEAD').decode().strip(),
            'runtimeFileSha256':expected,'runtimeGitBlobSha1':{name:proof['gitBlobSha1'][name] for name in expected},
            'runtimeFilesIndependentlyMatchedToCandidateGitBytes':76,
            'sm505Observer':{'file':observer,'gitBlobSha1':git_blob(observer_bytes),'sha256':digest(observer_bytes)},
            'boundary':'The diagnostic checkout may have a different HEAD. Every served runtime byte is compared to the explicit candidate Git object, and the original report commit/tree must match that candidate.'}

def audit_sm505(root,source):
    p=data_dir(root,'sm505-presentation-browser.json')
    report_path=p/'sm505-presentation-browser.json';r=json.loads(report_path.read_text())
    assert r['schema']=='steelmoth-sm505-presentation-browser/v1'
    assert r['ok'] is True and not r.get('error')
    assert r.get('javascriptExceptions')==[] and r['browserExitCode']==0
    before=r['beforeFallback'];presenter=before['presenter']
    assert before['requested']==before['active']==before['presentation']=='webgpu'
    assert before['canvasCount']==1 and before['canvasId']=='webgpuPresentation'
    assert before['sceneSchema']=='steelmoth-render-scene/v1' and before['bridgeInstalled'] is True
    assert before['autoWebGPUEnabled'] is False and before['gtaoEnabled'] is False
    assert presenter['completedFrames']>=2 and presenter['presentedFrames']>=2
    fallback=r['fallback']
    assert fallback['activeBackend']==fallback['presentationBackend']=='webgl2'
    assert fallback['status']=='fallback-runtime' and fallback['autoWebGPUEnabled'] is False
    failure=fallback.get('lastFailure') or fallback.get('firstFailure') or {}
    assert (failure.get('error') or {}).get('message')=='sm505-hosted-fallback-probe'
    phase=r['reselectionWait'];state=phase['lastState']
    assert phase['completed'] is True and type(phase['pollCount']) is int and phase['pollCount']>=1
    for key in ('elapsedSeconds','globalDeadlineRemainingSeconds','requestReturnedSeconds'):
        assert isinstance(phase[key],(int,float)) and math.isfinite(phase[key]) and phase[key]>=0
    assert phase['elapsedSeconds']<phase['globalDeadlineRemainingSeconds']<=240
    assert phase['requestReturnedSeconds']<=phase['elapsedSeconds']
    assert state['selection']=='fulfilled' and state['error'] is None and state['runtimeError'] is None
    assert state['requestedBackend']==state['activeBackend']==state['presentationBackend']=='webgpu'
    assert state['presenterReady'] is True and state['presenterClosed'] is False
    assert type(state['completedFrames']) is int and state['completedFrames']>=1 and state['presentationCanvasCount']==1
    assert 0<=state['selectionInvokeDelayMs']<=state['selectionElapsedMs']
    assert state['selectionElapsedMs']/1000<=phase['elapsedSeconds']+.01
    selected=r['reselected'];final=r['final']
    assert selected['activeBackend']==selected['presentationBackend']=='webgpu' and selected['status']=='ready'
    assert selected['webgpuPresenter']['completedFrames']>=1 and selected['autoWebGPUEnabled'] is False
    assert final['activeBackend']==final['presentationBackend']=='webgl2' and final['status']=='ready' and final['autoWebGPUEnabled'] is False
    assert final.get('webgpuPresenter') is None
    native_png=png_identity(p/r['webgpuScreenshot']['file'])
    assert native_png['bytes']==r['webgpuScreenshot']['bytes']
    assert r['webgpuScreenshot']['presentationBackend']=='webgpu'
    fallback_png=png_identity(p/'sm505-presentation-browser.png')
    assert fallback_png['bytes']==r['screenshotBytes']
    events=browser_events(r);assert events['errorCount']==0,events['errors']
    return {'ok':True,'report':identity(report_path),'archive':archive_identity(p),
            'sourceObserver':source['sm505Observer'],'sourceBinding':'SM505 report has no complete runtime file map. Candidate and merge-checkout full-tree association is independently checked by the workflow/graphics provenance audit; the ordinary-presentation report below carries the complete served runtime map.',
            'browserVersion':r['browserVersion'],'softwareProfile':r.get('softwareProfile'),
            'startup':{'requested':before['requested'],'active':before['active'],'presentation':before['presentation'],'completedFrames':presenter['completedFrames'],'presentedFrames':presenter['presentedFrames'],'canvasCount':before['canvasCount'],'autoWebGPUEnabled':False,'extent':presenter.get('extent')},
            'intentionalFallback':{'active':fallback['activeBackend'],'presentation':fallback['presentationBackend'],'status':fallback['status'],'trigger':failure.get('trigger'),'expectedError':failure.get('error')},
            'reselectionWait':phase,'reselectedCompletedFrames':selected['webgpuPresenter']['completedFrames'],
            'final':{'active':final['activeBackend'],'presentation':final['presentationBackend'],'status':final['status'],'autoWebGPUEnabled':False,'presenterAbsent':True,'zeroNativeCanvasSourceAssertionPassed':True},
            'javascriptExceptions':r['javascriptExceptions'],'browserEvents':events,'browserExitCode':r['browserExitCode'],
            'captures':[native_png,fallback_png],
            'interpretation':'A primitive acknowledgment returns separately from actual asynchronous device/presenter initialization. The original 240-second workload deadline and 30-second CDP receive timeout remain in the tested observer. Selection and a genuine completed native frame are both mandatory; manager-ready alone is rejected. Earlier failed artifacts remain retained.'}

def audit_presentation(root,source,source_root):
    p=data_dir(root,'report.json');r=json.loads((p/'report.json').read_text())
    assert r['ok'] is True and r['sourceUnchanged'] is True
    assert r['source']['commit']==source['candidateCommit'] and r['source']['tree']==source['candidateTree']
    assert r['source']['runtimeFileSha256']==r['sourceAfter']['runtimeFileSha256']==source['runtimeFileSha256']
    assert r['javascriptExceptions']==[] and r['browserExitCode']==0
    assert r['performanceAcceptance'] is False and r['physicalAcceptance'] is False
    manifest=[]
    for line in (p/'SHA256SUMS.txt').read_text().splitlines():
        expected,name=line.split(maxsplit=1);name=name.lstrip('*')
        assert not Path(name).is_absolute() and '..' not in Path(name).parts
        assert digest((p/name).read_bytes())==expected,name
        manifest.append(name)
    assert len(manifest)==10
    for filename,sha in r['source']['observerSha256'].items():
        b=subprocess.check_output(['git','-C',str(source_root),'show',source['candidateCommit']+':tools/'+filename])
        assert digest(b)==sha,filename
    assert digest((p/'injected-campaign.js').read_bytes())==r['source']['observerSha256']['native_gameplay_campaign.js']
    captures=[]
    for item in r['captures']:
        image=png_identity(p/item['file']);assert image['sha256']==item['sha256']
        captures.append({**item,'pngIdentity':image})
    assert len(captures)==6
    states=[]
    for name in ('initial','controlsAndMovement','switchToWebGL2','switchToWebGPU','resize-small','resize-restored','deviceLoss'):
        state=r[name];d=state['runtime'];presenter=d.get('webgpuPresenter') or {}
        native=name not in ('switchToWebGL2','deviceLoss')
        assert d['activeBackend']==d['presentationBackend']==('webgpu' if native else 'webgl2')
        assert state['presentationCanvases']==int(native) and d['autoWebGPUEnabled'] is False
        if native:
            assert presenter['completedFrames']>=1
            assert presenter['foliageFrame']['source']=='original-gameplay-foliage'
            assert presenter['foliageFrame']['instanceCount']==20
            assert not ((d.get('webgpu') or {}).get('uncapturedErrors') or [])
        states.append({'name':name,'canvas':state['canvas'],'presentationCanvases':state['presentationCanvases'],'activeBackend':d['activeBackend'],'presentationBackend':d['presentationBackend'],'status':d['status'],'completedFrames':presenter.get('completedFrames'),'foliageFrame':presenter.get('foliageFrame'),'simulationSteps':state['simulationSteps'],'renderedFrames':state['renderedFrames']})
    assert r['resize-small']['canvas']==[480,270] and r['resize-restored']['canvas']==[960,540]
    assert r['deviceLoss']['runtime']['status']=='fallback-device-lost'
    moved=r['controlsAndMovement']['runtime']['webgpuPresenter']['foliageFrame']
    assert moved['timeSeconds']>0
    for name in ('switchToWebGPU','resize-small','resize-restored'):
        assert r[name]['runtime']['webgpuPresenter']['foliageFrame']==moved
    lifecycle=[]
    for item in r['nativeEffectLifecycle']:
        assert item['settings']=={'atmosphere':'Off','foliageLighting':False,'gtao':'Off','presentationGrade':'Night','shadowEdges':'Soft','ssgi':'Off','waterLighting':False}
        assert set(item['allocated'])=={'atmosphere','gtao','ssgi','temporal'} and not any(item['allocated'].values())
        lifecycle.append({key:item[key] for key in ('label','allocated','settings')})
    assert len(lifecycle)==5
    retirements=[]
    for item in r['resourceRetirementChecks']:
        assert item['ok'] is True and item['coordinatorClosed'] is True
        retirements.append({key:item[key] for key in ('name','ok','coordinatorClosed','producers')})
    events=browser_events(r);assert events['errorCount']==0,events['errors']
    return {'ok':True,'report':identity(p/'report.json'),'archive':archive_identity(p),
            'sourceCommit':r['source']['commit'],'sourceTree':r['source']['tree'],
            'runtimeFilesVerified':76,'runtimeSourceUnchanged':True,'observerSha256':r['source']['observerSha256'],
            'manifestHashesVerified':len(manifest),'captures':captures,
            'browser':r['browser'],'adapter':r['adapter'],'configuration':r['configuration'],
            'durationSeconds':r['durationSeconds'],'ordinaryStates':states,'defaultEffectLifecycle':lifecycle,
            'resourceRetirementChecks':retirements,'deviceLossBoundary':r['deviceLoss'].get('boundary'),
            'javascriptExceptions':r['javascriptExceptions'],'browserEvents':events,'browserExitCode':r['browserExitCode'],
            'boundary':'This is a bounded actual original-game control/backend/resize/GPUDevice.destroy exercise. Default Off producers are unallocated; the all-on effects/campaign artifacts qualify their allocated retirement separately. This is not a long soak or physical GPU admission.'}

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--source-root',required=True,type=Path)
    ap.add_argument('--source-ref',required=True)
    ap.add_argument('--presentation',required=True,type=Path)
    ap.add_argument('--gpu',required=True,type=Path)
    ap.add_argument('--portable-proof',required=True,type=Path)
    ap.add_argument('--out',required=True,type=Path)
    args=ap.parse_args()
    result={'schema':'steelmoth-final-native-presentation-audit/v1','ok':False,
            'admission':{'autoWebGPUEnabled':False,'physicalAcceptance':False,'ownerAcceptance':False,'performanceAcceptance':False,'release':'Draft/HOLD'}}
    try:
        proof=json.loads(args.portable_proof.read_text())
        source=verify_source(args.source_root,args.source_ref,proof)
        result['source']=source
        result['presentation']=audit_presentation(args.presentation,source,args.source_root)
        result['sm505']=audit_sm505(args.gpu,source)
        result['ok']=True
    except Exception as exc:
        result['error']={'type':type(exc).__name__,'message':str(exc)}
    args.out.parent.mkdir(parents=True,exist_ok=True)
    args.out.write_text(json.dumps(result,indent=2,sort_keys=True)+'\n')
    phase=(result.get('sm505') or {}).get('reselectionWait') or {}
    print(json.dumps({'kind':'native-presentation-audit','ok':result['ok'],'candidateCommit':args.source_ref,
                      'sourceRuntimeFiles':(result.get('source') or {}).get('runtimeFilesIndependentlyMatchedToCandidateGitBytes'),
                      'presentationOk':(result.get('presentation') or {}).get('ok'),
                      'sm505Ok':(result.get('sm505') or {}).get('ok'),'reselectionWait':phase,
                      'out':str(args.out),'outSha256':digest(args.out.read_bytes()),'error':result.get('error')},sort_keys=True))
    return 0 if result['ok'] else 1
if __name__=='__main__':raise SystemExit(main())
