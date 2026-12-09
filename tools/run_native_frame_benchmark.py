#!/usr/bin/env python3
"""Matched-quality software profiling of actual ordinary native renderer commands.

This does not replace the guarded physical 1080p target campaign. Both kernels
use the same captured authored game scene, native extent, controls and quality.
"""
from __future__ import annotations
import argparse
import datetime as dt
import functools
import http.server
import json
import math
import re
from pathlib import Path
import platform
import subprocess
import tempfile
import threading
import time
import urllib.parse


ROOT=Path(__file__).resolve().parents[1]
OBSERVERS=('native_frame_timing.js','native_frame_accounting.js','native_effect_capture.js','run_native_frame_benchmark.py')


def validate_timing_case(result, mode):
    if result.get('ok') is not True or result.get('physicalAcceptance') is not False or result.get('performanceAcceptance') is not False:
        raise ValueError('timing case cannot claim target acceptance or hide failure')
    config=result.get('configuration') or {}
    count,warmup=config.get('samples'),config.get('warmup')
    if type(count) is not int or count<2 or type(warmup) is not int or warmup<1 or config.get('kernelMode')!=mode:
        raise ValueError('exact requested sample/warmup/kernel identity required')
    if result.get('timestampDiagnostics',{}).get('supported') is not True:
        raise ValueError('actual timestamp-query support required')
    frames=result.get('rawFrames',[]); coverage=result.get('coverage',[])
    if len(frames)!=count or len(coverage)!=count:
        raise ValueError('all raw timestamp frames and submission coverage required')
    accounting=result.get('frameAccounting') or {}
    if accounting!={'warmup':warmup,'retained':count,'completedDelta':warmup+count,'droppedDelta':0}:
        raise ValueError('exact completed/dropped frame accounting required')
    values={'commandGpu':[],'queueSpanGpu':[],'callbackWall':[]}
    def finite(value, positive=False):
        return type(value) in (int,float) and math.isfinite(value) and (value>0 if positive else value>=0)
    for frame,row in zip(frames,coverage):
        submissions=row.get('submissions')
        if row.get('restored') is not True or row.get('unmeasuredSubmissions')!=0 or type(submissions) is not int or submissions<1:
            raise ValueError('complete submission coverage and restoration required')
        if len(frame.get('passes',[]))!=1:
            raise ValueError('one complete production renderer pass per frame required')
        p=frame['passes'][0];spans=p.get('commandSpans',[])
        if len(spans)!=submissions or p.get('commandSubmissionCount')!=submissions:
            raise ValueError('GPU span count must match every actual submission')
        if not finite(p.get('commandGpuMs'),True) or not finite(p.get('queueSpanGpuMs'),True) or not finite(p.get('cpuCallbackMs')):
            raise ValueError('finite genuine GPU timestamp durations required')
        if any(span.get('gpuAvailable') is not True or not finite(span.get('gpuMs')) for span in spans):
            raise ValueError('every submission requires a valid timestamp result')
        if not math.isclose(sum(span['gpuMs'] for span in spans),p['commandGpuMs'],rel_tol=1e-10,abs_tol=1e-9):
            raise ValueError('command GPU sum does not match raw atomic spans')
        values['commandGpu'].append(p['commandGpuMs'])
        values['queueSpanGpu'].append(p['queueSpanGpuMs'])
        values['callbackWall'].append(p['cpuCallbackMs'])
    for key,rows in values.items():
        ordered=sorted(rows); summary=result.get('statistics',{}).get(key,{})
        expected={'count':count,'meanMs':sum(rows)/count,'medianMs':ordered[math.ceil(count*.5)-1],
            'p95Ms':ordered[math.ceil(count*.95)-1],'minMs':ordered[0],'maxMs':ordered[-1]}
        if any(not finite(summary.get(k)) or not math.isclose(summary[k],v,rel_tol=1e-10,abs_tol=1e-9) for k,v in expected.items()):
            raise ValueError('retained summary differs from raw GPU/callback measurements: '+key)
    boundary=config.get('frameBoundary','replay')
    if boundary not in ('replay','ordinary'):
        raise ValueError('explicit recognized frame boundary required')
    if 'frameBoundary' in config:
        for row in coverage:
            resources=row.get('resources') or {}
            calls=resources.get('calls') or {}
            if resources.get('restored') is not True or not calls:
                raise ValueError('complete resource-creation accounting and restoration required')
            if any(type(value) is not int or value<0 for value in calls.values()):
                raise ValueError('resource call counts must be nonnegative integers')
            wall=resources.get('synchronousCallWallMs') or {}
            if set(wall)!=set(calls) or any(not finite(value) for value in wall.values()):
                raise ValueError('synchronous resource-call wall timings required')
    if boundary=='ordinary':
        ordinary=result.get('ordinaryFrames') or []
        if len(ordinary)!=count:
            raise ValueError('every retained frame requires complete ordinary boundaries')
        fields=('completeFrameWallMs','renderCallWallMs','nativeDrainWallMs','cpuScenePrepMs',
                'cpuSceneSubmitMs','cpuSynchronousTotalMs','lastHostCompletionWaitMs')
        for row in ordinary:
            if row.get('schema')!='steelmoth-ordinary-frame-boundary/v1' or row.get('restored') is not True:
                raise ValueError('original ordinary frame observer and restoration required')
            if row.get('completedDelta')!=1 or row.get('submittedDelta')!=1 or row.get('droppedDelta')!=0:
                raise ValueError('exact ordinary-frame completion required')
            if any(not finite(row.get(key)) for key in fields):
                raise ValueError('finite actual ordinary-frame boundaries required')
            if not math.isclose(row['cpuScenePrepMs']+row['cpuSceneSubmitMs'],row['cpuSynchronousTotalMs'],rel_tol=1e-8,abs_tol=1e-6):
                raise ValueError('ordinary CPU phase sum mismatch')
            if row['renderCallWallMs']>row['completeFrameWallMs']+1e-6 or row['lastHostCompletionWaitMs']>row['nativeDrainWallMs']+1e-6:
                raise ValueError('ordinary frame boundary intervals are inconsistent')
        for key in fields:
            rows=sorted(row[key] for row in ordinary)
            summary=result.get('ordinaryStatistics',{}).get(key,{})
            expected={'count':count,'meanMs':sum(rows)/count,'medianMs':rows[math.ceil(count*.5)-1],
                'p95Ms':rows[math.ceil(count*.95)-1],'minMs':rows[0],'maxMs':rows[-1]}
            if any(not finite(summary.get(k)) or not math.isclose(summary[k],v,rel_tol=1e-10,abs_tol=1e-9) for k,v in expected.items()):
                raise ValueError('ordinary-frame summary differs from retained boundaries: '+key)
    elif result.get('ordinaryFrames'):
        raise ValueError('replayed frames cannot claim original scene-construction observations')
    before=result.get('sceneFingerprintBefore')
    if not isinstance(before,str) or not re.fullmatch('[0-9a-f]{64}',before) or before!=result.get('sceneFingerprintAfter'):
        raise ValueError('scene changed within a timing case')
    for key in ('world','darkBloom'):
        digest=result.get(key,{}).get('sha256')
        if not isinstance(digest,str) or not re.fullmatch('[0-9a-f]{64}',digest):
            raise ValueError('actual output byte hashes required: '+key)
    return result


def compare_pairs(cases, repeats):
    if type(repeats) is not int or repeats<1 or len(cases)!=2*repeats:
        raise ValueError('exact paired repeat count required')
    comparisons=[]
    for repeat in range(repeats):
        pair=[row for row in cases if row.get('repeat')==repeat]
        if len(pair)!=2 or {row.get('mode') for row in pair}!={'reference','bounded'}:
            raise ValueError('each repeat requires both exact kernel modes')
        ref=next(row['result'] for row in pair if row['mode']=='reference')
        candidate=next(row['result'] for row in pair if row['mode']=='bounded')
        validate_timing_case(ref,'reference');validate_timing_case(candidate,'bounded')
        same=(ref.get('sceneFingerprintBefore')==candidate.get('sceneFingerprintBefore')
              and ref.get('world',{}).get('sha256')==candidate.get('world',{}).get('sha256')
              and ref.get('darkBloom',{}).get('sha256')==candidate.get('darkBloom',{}).get('sha256'))
        if not same or not ref.get('world',{}).get('sha256') or not ref.get('darkBloom',{}).get('sha256'):
            raise ValueError('kernel comparison changed actual HDR/residual pixels or scene quality')
        for key in ('samples','warmup','renderSettings','effects','extent','room','inputIdentity','frameBoundary'):
            if ref['configuration'].get(key)!=candidate['configuration'].get(key):
                raise ValueError('matched-quality configuration differs: '+key)
        old=ref['statistics']['commandGpu'];new=candidate['statistics']['commandGpu']
        if old['meanMs']<=0 or new['meanMs']<=0:
            raise ValueError('genuine positive command GPU timing required')
        comparisons.append({'repeat':repeat,'matchedQuality':True,
            'sceneSha256':ref['sceneFingerprintBefore'],'worldSha256':ref['world']['sha256'],
            'darkBloomSha256':ref['darkBloom']['sha256'],
            'referenceCommandMeanMs':old['meanMs'],'boundedCommandMeanMs':new['meanMs'],
            'referenceCommandP95Ms':old['p95Ms'],'boundedCommandP95Ms':new['p95Ms'],
            'meanReductionPercent':100*(old['meanMs']-new['meanMs'])/old['meanMs'],
            'p95ReductionPercent':100*(old['p95Ms']-new['p95Ms'])/old['p95Ms'],
            'referenceQueueSpanMeanMs':ref['statistics']['queueSpanGpu']['meanMs'],
            'boundedQueueSpanMeanMs':candidate['statistics']['queueSpanGpu']['meanMs']})
    return comparisons


def main():
    from run_native_gameplay_campaign import (PRELOAD, SOFTWARE_PROFILES, QuietHandler,
        capture, sha, source_identity, source_equal, wait, write_json)
    from diagnose_sm505_presentation import ObserverCDP
    from validate_webgpu_ssgi_browser import browser_path, stop_browser, wait_for_page
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--root',type=Path,default=ROOT)
    parser.add_argument('--browser')
    parser.add_argument('--software-profile',choices=tuple(SOFTWARE_PROFILES),default='swiftshader-vulkan')
    parser.add_argument('--room',type=int,default=1,help='Authored room reached through actual campaign controls, 0..8')
    parser.add_argument('--frame-boundary',choices=('replay','ordinary'),default='replay',help='replay retains the historical presenter-only experiment; ordinary includes original Game.render scene construction and native completion')
    parser.add_argument('--effect-profile',choices=('off','all'),default='off',help='Identical independent effect settings for both kernels; all uses Medium GTAO/SSGI/atmosphere plus water/foliage lighting')
    parser.add_argument('--warmup',type=int,default=10)
    parser.add_argument('--samples',type=int,default=30)
    parser.add_argument('--repeats',type=int,default=3)
    parser.add_argument('--width',type=int,default=960)
    parser.add_argument('--height',type=int,default=540)
    parser.add_argument('--timeout',type=int,default=1800)
    args=parser.parse_args()
    if not 0<=args.room<9 or not 1<=args.warmup<=1000 or not 2<=args.samples<=2000 or not 1<=args.repeats<=5 or not 320<=args.width<=1920 or not 180<=args.height<=1080 or not 60<=args.timeout<=3600:
        parser.error('invalid bounded room/sample/extent/timeout configuration')
    root,out=args.root.resolve(),args.out.resolve()
    if out.exists(): parser.error('--out must be new; retain every attempt')
    out.mkdir(parents=True)
    report={'schema':'steelmoth-native-matched-benchmark/v1','ok':False,
        'startedAt':dt.datetime.now(dt.timezone.utc).isoformat(),
        'configuration':{'room':args.room,'warmup':args.warmup,'samples':args.samples,'repeats':args.repeats,
            'width':args.width,'height':args.height,'dpr':1,'quality':'Medium',
            'softwareProfile':args.software_profile,'adapterRequest':'software','effectProfile':args.effect_profile,'frameBoundary':args.frame_boundary},
        'host':{'platform':platform.platform(),'processor':platform.processor()},
        'cases':[],'captures':[],'physicalAcceptance':False,'performanceAcceptance':False,
        'boundary':'Exact ordinary authored scene, captured after real campaign movement and replayed through the unchanged production presenter. Frame-boundary mode explicitly records whether CPU scene preparation is included. Genuine command-submission GPU timestamps and broader queue spans are separate. Software timing is descriptive and never physical admission.'}
    server=proc=cdp=None
    started=time.monotonic()
    try:
        report['source']=source_identity(root,OBSERVERS)
        executable=browser_path(args.browser)
        if not executable: raise RuntimeError('installed Chrome/Chromium unavailable')
        server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(QuietHandler,directory=str(root)))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        query=urllib.parse.urlencode({'rendererBackend':'webgpu','webgpuQuality':'Medium'})
        url=f'http://127.0.0.1:{server.server_address[1]}/index.html?{query}'
        with tempfile.TemporaryDirectory(prefix='steelmoth-native-timing-',ignore_cleanup_errors=True) as profile:
            command=[executable,'--headless=new','--no-sandbox','--no-first-run','--no-default-browser-check',
                '--disable-background-networking','--disable-component-update','--disable-sync',
                '--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
                '--force-device-scale-factor=1','--remote-debugging-port=0','--remote-allow-origins=*',
                '--user-data-dir='+profile,*SOFTWARE_PROFILES[args.software_profile],'about:blank']
            report['browserCommand']=[x if not x.startswith('--user-data-dir=') else '--user-data-dir=<fresh-isolated>' for x in command]
            deadline=time.monotonic()+args.timeout
            with (out/'browser.log').open('wb') as log:
                proc=subprocess.Popen(command,stdout=log,stderr=log,start_new_session=True)
                try:
                    target=wait_for_page(proc,Path(profile),deadline)
                    cdp=ObserverCDP(target['webSocketDebuggerUrl'],timeout=1200,deadline=deadline)
                    for method in ('Runtime.enable','Page.enable','Log.enable'): cdp.call(method)
                    report['browser']=cdp.call('Browser.getVersion')
                    cdp.call('Emulation.setDeviceMetricsOverride',{'width':args.width,'height':args.height,'deviceScaleFactor':1,'mobile':False})
                    cdp.call('Page.addScriptToEvaluateOnNewDocument',{'source':PRELOAD})
                    (out/'preload.js').write_text(PRELOAD,encoding='utf-8')
                    cdp.call('Page.navigate',{'url':url})
                    wait(cdp,"document.body?.dataset.ready==='1' && !!globalThis.steelMothBackendRuntime && !!game?.renderSceneBridge",min(deadline,time.monotonic()+180),'ordinary game startup')
                    wait(cdp,"steelMothBackendRuntime.presentationBackend==='webgpu' && steelMothBackendRuntime.status==='ready'",min(deadline,time.monotonic()+180),'ordinary native presentation',True)
                    for name in ('native_gameplay_campaign.js','native_effect_capture.js','native_frame_accounting.js','native_frame_timing.js'):
                        source=(ROOT/'tools'/name).read_text(encoding='utf-8')
                        (out/('injected-'+name)).write_text(source,encoding='utf-8');cdp.evaluate(source)
                    cdp.evaluate("import('./engine/webgpu_performance.js')")
                    cdp.evaluate("globalThis.nativeCampaign=new NativeGameplayCampaign({backend:'webgpu',renderEverySteps:120});nativeCampaign.start()")
                    report['adapter']=cdp.evaluate("steelMothBackendRuntime.diagnostics().webgpu.adapterInfo")
                    if 'swiftshader' not in json.dumps(report['adapter']).lower():
                        raise RuntimeError('requested software profile did not expose the expected SwiftShader adapter')
                    for room in range(args.room+1):
                        cdp.evaluate(f'nativeCampaign.room({room})')
                        if room<args.room: cdp.evaluate('nativeCampaign.next()')
                    report['ordinaryProgress']=cdp.evaluate('nativeCampaign.progress()')
                    report['initialCapture']=capture(cdp,out,'00-ordinary-native-room')
                    report['inputIdentity']=cdp.evaluate("globalThis.nativeEffectCapture=new SteelMothNativeEffectCapture.NativeEffectCapture(nativeCampaign);nativeEffectCapture.initialize()")
                    options={'gtao':'Off','ssgi':'Off','waterLighting':False,'foliageLighting':False,
                             'atmosphere':'Off','shadowEdges':'Soft','presentationGrade':'Night'}
                    if args.effect_profile=='all':
                        options.update(gtao='Medium',ssgi='Medium',atmosphere='Medium',waterLighting=True,foliageLighting=True)
                    cdp.evaluate('steelMothWebGPUEffectsRuntime.setOptions('+json.dumps(options)+",{persist:false,source:'matched-timestamp-profile'})")
                    for repeat in range(args.repeats):
                        order=('reference','bounded') if repeat%2==0 else ('bounded','reference')
                        for mode in order:
                            name=f'r{repeat+1}-{mode}'
                            options={'warmup':args.warmup,'samples':args.samples,'label':name,'kernelMode':mode,'frameBoundary':args.frame_boundary}
                            result=cdp.evaluate('nativeMeasureFrames('+json.dumps(options)+')')
                            row={'repeat':repeat,'mode':mode,'result':result}
                            report['cases'].append(row);write_json(out/(name+'.json'),row)
                            write_json(out/'report.json',report)
                            if result.get('ok') is not True: raise RuntimeError('native timestamp case failed: '+json.dumps(result.get('errors')))
                            report['captures'].append(capture(cdp,out,name))
                            print('NATIVE_TIMING_CASE '+json.dumps({'repeat':repeat,'mode':mode,'statistics':result['statistics'],'world':result['world'],'coverageFrames':len(result['coverage'])}),flush=True)
                    report['comparisons']=compare_pairs(report['cases'],args.repeats)
                    report['cleanup']=cdp.evaluate("steelMothBackendRuntime.presenter.bloom.setKernelMode('reference');nativeEffectCapture.close()")
                    if report['cleanup'].get('controlsRestored') is not True: raise RuntimeError('native controls were not restored')
                    if cdp.exceptions: raise RuntimeError('unexpected JavaScript exceptions')
                    report['ok']=True
                except Exception:
                    if cdp:
                        try:
                            cdp.deadline=None;cdp.timeout=10
                            report['failureState']=cdp.evaluate("({runtime:globalThis.steelMothBackendRuntime?.diagnostics?.(),game:globalThis.game?.diagnostics?.(),errors:globalThis.__smNativeCampaignErrors||[]})")
                            report['failureCapture']=capture(cdp,out,'failure-preserved')
                        except Exception as error: report['failureCaptureError']=str(error)
                    raise
                finally:
                    if cdp:
                        report['javascriptExceptions']=cdp.exceptions;report['browserEvents']=cdp.events[-64:]
                        cdp.deadline=None;cdp.timeout=5
                    stop_browser(proc,cdp);report['browserExitCode']=proc.poll();proc=cdp=None
    except Exception as error:
        report['error']=str(error);report['ok']=False
    finally:
        if proc: stop_browser(proc,cdp)
        if server: server.shutdown();server.server_close()
        try:
            report['sourceAfter']=source_identity(root,OBSERVERS)
            report['sourceUnchanged']=source_equal(report['source'],report['sourceAfter'])
            if not report['sourceUnchanged']: report['ok']=False;report['sourceError']='served or injected source changed'
        except Exception as error: report['ok']=False;report['sourceError']=str(error)
        report['durationSeconds']=time.monotonic()-started
        report['finishedAt']=dt.datetime.now(dt.timezone.utc).isoformat()
        write_json(out/'report.json',report)
        files=sorted(p for p in out.rglob('*') if p.is_file() and p.name!='SHA256SUMS.txt')
        (out/'SHA256SUMS.txt').write_text(''.join(f'{sha(p)}  {p.relative_to(out).as_posix()}\n' for p in files),encoding='utf-8')
    print('NATIVE_MATCHED_BENCHMARK '+json.dumps({'ok':report['ok'],'sourceCommit':report.get('source',{}).get('commit'),
        'comparisons':report.get('comparisons'),'error':str(report.get('error',''))[:5000],
        'physicalAcceptance':False,'performanceAcceptance':False}))
    return 0 if report['ok'] else 1


if __name__=='__main__': raise SystemExit(main())

