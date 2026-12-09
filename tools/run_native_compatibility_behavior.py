#!/usr/bin/env python3
"""Mandatory ordinary-page behavior under explicit graphics faults.

The real index, renderer sources, assets and original gameplay controller run in
fresh Chromium profiles. Only named capability boundaries are deliberately
disabled/injected. Passing these negative controls is not browser capability,
native presentation, visual acceptance, or physical performance qualification.
"""
from __future__ import annotations

import argparse
import base64
import functools
import http.server
import json
import os
from pathlib import Path
import platform
import subprocess
import tempfile
import threading
import time

from diagnose_sm505_presentation import ObserverCDP
from run_native_gameplay_campaign import PRELOAD, QuietHandler, sha, source_identity, source_equal, wait, write_json
from run_native_gameplay_firefox import capability_status, validate_unsupported_startup
from validate_webgpu_ssgi_browser import browser_path, stop_browser, wait_for_page

ROOT = Path(__file__).resolve().parents[1]
CASES = ('webgl-disabled-auto', 'webgl-disabled-webgpu', 'webgpu-api-absent', 'webgpu-adapter-null', 'webgpu-device-rejected')
FAULTS = {
    'webgpu-api-absent': "Object.defineProperty(navigator,'gpu',{configurable:true,value:undefined});",
    'webgpu-adapter-null': "Object.defineProperty(navigator,'gpu',{configurable:true,value:{requestAdapter:async options=>{__smCompatibilityFault.calls.push(options);return null}}});",
    'webgpu-device-rejected': "Object.defineProperty(navigator,'gpu',{configurable:true,value:{requestAdapter:async options=>{__smCompatibilityFault.calls.push(options);return{features:new Set(),limits:{},info:{description:'deliberately rejected capability boundary'},requestDevice:async()=>{throw new Error('deliberate requestDevice rejection')}}}}});",
}
STARTUP_OBSERVATION = """Promise.resolve(globalThis.steelMothBackendReady).then(()=>({
failure:globalThis.steelMothStartupFailure||null,ready:document.body?.dataset.ready||null,startupState:document.body?.dataset.startupState||null,
text:document.body?.innerText||'',gamePresent:!!globalThis.game,nativeCanvases:document.querySelectorAll('#webgpuPresentation').length,
nativeResourcesActive:!!(globalThis.steelMothBackendRuntime?.manager||globalThis.steelMothBackendRuntime?.presenter||globalThis.steelMothBackendRuntime?.infrastructure),
runtime:globalThis.steelMothBackendRuntime?.diagnostics?.()||null,errors:globalThis.__smNativeCampaignErrors||[],backendModuleError:globalThis.steelMothBackendRuntimeError||null}))"""


def screenshot(cdp, out, name):
    result = cdp.call('Page.captureScreenshot', {'format': 'png', 'fromSurface': True})
    payload = base64.b64decode(result.get('data', ''), validate=True)
    if not payload.startswith(b'\x89PNG\r\n\x1a\n'):
        raise RuntimeError('actual compositor screenshot missing')
    path = out / (name + '.png'); path.write_bytes(payload)
    return {'file': path.name, 'sha256': sha(path), 'bytes': len(payload)}


def execute_case(name, root, out, executable, timeout):
    out.mkdir()
    value = {'case': name, 'ok': False, 'captures': [], 'nativePresentation': 'NOT_TESTED',
             'capabilityInjection': FAULTS.get(name), 'browserGraphicsOverride': '--disable-webgl' if name.startswith('webgl-disabled') else None}
    handler = functools.partial(QuietHandler, directory=str(root))
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    process = cdp = None
    began = time.monotonic()
    try:
        with tempfile.TemporaryDirectory(prefix='steelmoth-compatibility-', ignore_cleanup_errors=True) as profile:
            command = [executable, '--headless=new', '--no-first-run', '--no-default-browser-check',
                       '--disable-background-networking', '--disable-component-update', '--disable-sync',
                       '--force-device-scale-factor=1', '--disable-dev-shm-usage', '--no-sandbox',
                       '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--window-size=960,540',
                       '--remote-debugging-port=0', '--remote-allow-origins=*', f'--user-data-dir={profile}']
            if name.startswith('webgl-disabled'):
                command.append('--disable-webgl')
            command.append('about:blank')
            value['browserCommand'] = [x if not x.startswith('--user-data-dir=') else '--user-data-dir=<fresh-isolated-profile>' for x in command]
            deadline = began + timeout
            with (out / 'browser.log').open('wb') as log:
                process = subprocess.Popen(command, cwd=root, stdout=log, stderr=log, start_new_session=os.name != 'nt',
                                           creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0) if os.name == 'nt' else 0)
                try:
                    target = wait_for_page(process, Path(profile), deadline)
                    cdp = ObserverCDP(target['webSocketDebuggerUrl'], timeout=30, deadline=deadline)
                    for method in ('Runtime.enable', 'Page.enable', 'Log.enable'):
                        cdp.call(method)
                    value['browser'] = cdp.call('Browser.getVersion')
                    cdp.call('Emulation.setDeviceMetricsOverride', {'width': 960, 'height': 540, 'deviceScaleFactor': 1, 'mobile': False})
                    fault = 'globalThis.__smCompatibilityFault={name:' + json.dumps(name) + ',calls:[]};\n' + FAULTS.get(name, '')
                    preload = PRELOAD + '\n' + fault
                    (out / 'preload.js').write_text(preload, encoding='utf-8')
                    cdp.call('Page.addScriptToEvaluateOnNewDocument', {'source': preload})
                    backend = 'auto' if name.endswith('-auto') else 'webgpu'
                    cdp.call('Page.navigate', {'url': f'http://127.0.0.1:{server.server_port}/index.html?rendererBackend={backend}'})
                    wait(cdp, "!!globalThis.steelMothStartupFailure || (document.body?.dataset.ready==='1' && !!globalThis.game?.renderSceneBridge && !!globalThis.steelMothBackendRuntime)", deadline, 'ordinary startup or explicit rejection')
                    if name.startswith('webgl-disabled'):
                        value['startupObservation'] = cdp.evaluate(STARTUP_OBSERVATION)
                        value['unsupportedBehavior'] = validate_unsupported_startup(value['startupObservation'])
                        value['captures'].append(screenshot(cdp, out, 'unsupported-startup'))
                        if value['unsupportedBehavior']['ok'] is not True:
                            raise RuntimeError('mandatory unsupported startup behavior failed')
                        value['requestedCapability'] = 'UNSUPPORTED'
                        value['gameplay'] = 'NOT_OBSERVED'
                    else:
                        wait(cdp, "String(globalThis.steelMothBackendRuntime?.status).startsWith('fallback')", deadline, 'explicit native failure fallback')
                        value['startupRuntime'] = cdp.evaluate('steelMothBackendRuntime.diagnostics()')
                        value['nativeCapability'] = capability_status(cdp.evaluate('!!navigator.gpu'), value['startupRuntime'])
                        expected = 'failed' if name == 'webgpu-device-rejected' else 'unavailable'
                        if value['nativeCapability']['status'] != expected:
                            raise RuntimeError('incorrect native failure classification: ' + json.dumps(value['nativeCapability']))
                        if value['startupRuntime']['presentationBackend'] != 'webgl2' or value['startupRuntime']['webgpu'] is not None:
                            raise RuntimeError('failed native initialization retained device or presentation ownership')
                        value['retired'] = cdp.evaluate("({canvases:document.querySelectorAll('#webgpuPresentation').length,presenter:!!steelMothBackendRuntime.presenter,infrastructure:!!steelMothBackendRuntime.infrastructure,manager:!!steelMothBackendRuntime.manager})")
                        if value['retired'] != {'canvases': 0, 'presenter': False, 'infrastructure': False, 'manager': False}:
                            raise RuntimeError('native resources not retired')
                        controller = (ROOT / 'tools/native_gameplay_campaign.js').read_text(encoding='utf-8')
                        cdp.evaluate(controller)
                        cdp.evaluate("globalThis.nativeCampaign=new NativeGameplayCampaign({backend:'webgl2',renderEverySteps:120});nativeCampaign.start()")
                        value['initial'] = cdp.evaluate('nativeCampaign.snapshot()')
                        value['controlsAndMovement'] = cdp.evaluate('nativeCampaign.modalAndInputChecks()')
                        value['captures'].append(screenshot(cdp, out, 'fallback-controls-and-movement'))
                        value['explicitWebGL2'] = cdp.evaluate("nativeCampaign.switchBackend('webgl2')")
                        # The inherited controller expects a presentation
                        # backend (webgl2/webgpu), while Auto is a request mode.
                        # Keep its existing WebGL2 health checks authoritative.
                        value['auto'] = cdp.evaluate("""(async()=>{
const before=JSON.stringify(nativeCampaign.progress());
await steelMothBackendRuntime.select('auto',{persist:false});
const after=await nativeCampaign.render('Auto compatibility selection');
nativeCampaign.check('Auto request preserves gameplay',JSON.stringify(nativeCampaign.progress())===before);
nativeCampaign.check('Auto request retains WebGL2 presentation',after.runtime.requestedBackend==='auto'&&after.runtime.activeBackend==='webgl2'&&after.runtime.presentationBackend==='webgl2'&&after.presentationCanvases===0);
return after})()""")
                        value['final'] = cdp.evaluate('nativeCampaign.snapshot()')
                        value['requestedCapability'] = 'INJECTED_FAILURE' if expected == 'failed' else 'UNSUPPORTED'
                        value['gameplay'] = 'CONTROLS_AND_MOVEMENT_PASS'
                    value['faultObservation'] = cdp.evaluate('globalThis.__smCompatibilityFault')
                    if value['faultObservation']['name'] != name:
                        raise RuntimeError('fault identity not retained')
                    if name == 'webgpu-adapter-null' and value['faultObservation']['calls'] != [{'powerPreference': 'high-performance'}, {'forceFallbackAdapter': True}]:
                        raise RuntimeError('preferred/fallback adapter negotiation was not observed')
                    value['javascriptErrors'] = cdp.evaluate('globalThis.__smNativeCampaignErrors||[]')
                    if value['javascriptErrors'] or cdp.exceptions:
                        raise RuntimeError('unexpected browser exception in mandatory behavior case')
                    value['ok'] = True
                except Exception as error:
                    value['error'] = str(error)
                    if cdp:
                        try:
                            cdp.deadline = time.monotonic() + 10
                            value['failureState'] = cdp.evaluate("({startup:globalThis.steelMothStartupFailure||null,runtime:globalThis.steelMothBackendRuntime?.diagnostics?.()||null,errors:globalThis.__smNativeCampaignErrors||[]})")
                            value['captures'].append(screenshot(cdp, out, 'failure-preserved'))
                        except Exception as capture_error:
                            value['failureCaptureError'] = str(capture_error)
                finally:
                    if cdp:
                        value['javascriptExceptions'] = cdp.exceptions
                        value['browserEvents'] = cdp.events[-128:]
                        cdp.deadline = None; cdp.timeout = 5
                    stop_browser(process, cdp); process = cdp = None
    except Exception as error:
        value['error'] = str(error)
    finally:
        if process:
            stop_browser(process, cdp)
        server.shutdown(); server.server_close()
        value['durationSeconds'] = time.monotonic() - began
        write_json(out / 'report.json', value)
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--browser')
    parser.add_argument('--timeout', type=int, default=240, help='Existing per-case workload bound; protocol calls stay capped at 30 seconds')
    parser.add_argument('--case', action='append', choices=CASES, dest='cases')
    args = parser.parse_args()
    if not 30 <= args.timeout <= 600:
        parser.error('timeout must be 30..600 seconds')
    root, out = args.root.resolve(), args.out.resolve()
    if out.exists():
        parser.error('--out must be new; earlier evidence is preserved')
    out.mkdir(parents=True)
    report = {'schema': 'steelmoth-native-compatibility-behavior/v1', 'ok': False, 'cases': [],
              'host': platform.platform(), 'physicalAcceptance': False, 'visualAcceptance': False,
              'performanceAcceptance': False, 'nativePresentationAcceptance': False,
              'boundary': 'Mandatory ordinary application behavior under named injected/disabled capabilities. No unsupported environment is claimed to present gameplay or native WebGPU.'}
    extras = ('run_native_compatibility_behavior.py', 'run_native_gameplay_firefox.py')
    try:
        report['source'] = source_identity(root, extras)
        executable = browser_path(args.browser)
        if not executable:
            raise RuntimeError('installed Chromium/Chrome unavailable')
        for name in args.cases or CASES:
            value = execute_case(name, root, out / name, executable, args.timeout)
            report['cases'].append(value)
            print('COMPATIBILITY BEHAVIOR', name, 'PASS' if value['ok'] else 'FAIL', value.get('error', ''), flush=True)
        report['ok'] = bool(report['cases']) and all(value['ok'] for value in report['cases'])
    except Exception as error:
        report['error'] = str(error)
    finally:
        try:
            report['sourceAfter'] = source_identity(root, extras)
            report['sourceUnchanged'] = source_equal(report.get('source') or {}, report['sourceAfter'])
            if not report['sourceUnchanged']:
                report['ok'] = False; report['sourceError'] = 'source changed during execution'
        except Exception as error:
            report['ok'] = False; report['sourceError'] = str(error)
        write_json(out / 'report.json', report)
        files = sorted(p for p in out.rglob('*') if p.is_file() and p.name != 'SHA256SUMS.txt')
        (out / 'SHA256SUMS.txt').write_text(''.join(f'{sha(p)}  {p.relative_to(out).as_posix()}\n' for p in files), encoding='utf-8')
    print('NATIVE COMPATIBILITY BEHAVIOR', 'PASS' if report['ok'] else 'FAIL', str(out), flush=True)
    return 0 if report['ok'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
