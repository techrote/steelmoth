#!/usr/bin/env python3
"""Ordinary-game Firefox campaign and explicit native-capability evidence.

This hosted correctness runner does not replace the separately guarded physical
Firefox qualification entrypoint. Unsupported native WebGPU remains an explicit
non-pass even when the complete natural WebGL2 fallback campaign passes.
"""
from __future__ import annotations

import argparse
import functools
import hashlib
import http.server
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import tempfile
import threading
import time
import urllib.parse

from run_native_gameplay_campaign import (PRELOAD, sha, source_equal, source_identity,
                                           validate_campaign, write_json)

ROOT = Path(__file__).resolve().parents[1]
PRELOAD_URL = '/__native_gameplay_firefox_observer__/preload.js'

PAGE_EVALUATE_SCRIPT = r"""
const done=arguments[arguments.length-1],source=arguments[0];
// Evaluate in the actual page realm: Marionette creates a fresh wrapper sandbox
// for each WebDriver call, so that sandbox's globalThis must not own observers.
Promise.resolve().then(()=>window.eval(source)).then(value=>done({ok:true,value}),error=>done({ok:false,error:String(error?.name||'Error')+': '+String(error?.message||error),stack:String(error?.stack||'')}));
"""

FIREFOX_CONSOLE_OBSERVER = r"""
globalThis.__smNativeFirefoxConsole=[];
(()=>{const original=console.error;console.error=function(...values){
  const text=values.map(value=>{try{return String(value?.stack||value?.message?[(value?.name||'Error'),(value?.message||String(value)),(value?.stack||'')].join(': '):value)}catch(_){return '<unprintable>'}}).join(' ');
  __smNativeFirefoxConsole.push(text.slice(0,4000));if(__smNativeFirefoxConsole.length>32)__smNativeFirefoxConsole.shift();
  return original.apply(this,values);
}})();
"""


def observer_payload(root):
    original = (root / 'index.html').read_bytes()
    marker = re.search(br'<head\b[^>]*>', original, re.IGNORECASE)
    if not marker:
        raise ValueError('ordinary index has no head insertion point')
    tag = ('\n<script src="' + PRELOAD_URL + '"></script>\n').encode('ascii')
    served = original[:marker.end()] + tag + original[marker.end():]
    preload = (PRELOAD + '\n' + FIREFOX_CONSOLE_OBSERVER).encode('utf-8')
    return {'index': served, 'preload': preload, 'identity': {
        'originalIndexSha256': hashlib.sha256(original).hexdigest(),
        'servedIndexSha256': hashlib.sha256(served).hexdigest(),
        'preloadSha256': hashlib.sha256(preload).hexdigest(),
        'boundary': 'Only the errors/seed/exact-extent observer is inserted. No fixture adapter, render harness, game-state writes or runtime source substitutions.'}}


class ObserverHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, observer, **kwargs):
        self.observer = observer
        super().__init__(*args, **kwargs)

    def log_message(self, *_):
        pass

    def do_GET(self):
        name = urllib.parse.urlsplit(self.path).path
        if name in ('/', '/index.html', PRELOAD_URL):
            payload = self.observer['preload'] if name == PRELOAD_URL else self.observer['index']
            self.send_response(200)
            self.send_header('Content-Type', 'text/javascript; charset=utf-8' if name == PRELOAD_URL else 'text/html; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        else:
            super().do_GET()


def firefox_preferences(override=False, webgl_force_enabled=False):
    values = {'layout.css.devPixelsPerPx': '1.0', 'browser.cache.disk.enable': False,
              'browser.cache.memory.enable': False, 'network.http.use-cache': False}
    if override:
        values['dom.webgpu.enabled'] = True
    if webgl_force_enabled:
        # Explicit diagnostic for GPU-less Windows contexts (Mozilla bug1970486).
        # Stock behavior and the guarded physical qualification remain unchanged.
        values['webgl.force-enabled'] = True
    return values


class FirefoxSession:
    def __init__(self, driver, client, deadline):
        self.driver, self.client, self.deadline = driver, client, deadline

    def remaining(self):
        result = self.deadline - time.monotonic()
        if result <= 0:
            raise TimeoutError('ordinary Firefox workload deadline')
        return result

    def call(self, method, *args, timeout=240):
        self.client.timeout = min(timeout, self.remaining())
        return method(*args)

    def evaluate(self, expression):
        script_timeout = min(235, self.remaining())
        self.call(self.driver.set_script_timeout, script_timeout)
        result = self.call(self.driver.execute_async_script, PAGE_EVALUATE_SCRIPT, expression)
        if not isinstance(result, dict) or result.get('ok') is not True:
            raise RuntimeError('Firefox evaluation failed: ' + str(result))
        return result.get('value')

    def wait(self, expression, label, seconds=180):
        previous_deadline = self.deadline
        self.deadline = min(previous_deadline, time.monotonic() + seconds)
        try:
            while time.monotonic() < self.deadline:
                result = self.evaluate(expression)
                if result:
                    return result
                time.sleep(.1)
            raise TimeoutError(label)
        finally:
            self.deadline = previous_deadline


def prepare_viewport(session, width, height):
    session.call(session.driver.set_window_size, width, height)
    for _ in range(4):
        actual = session.evaluate('({inner:[innerWidth,innerHeight],outer:[outerWidth,outerHeight],dpr:devicePixelRatio})')
        if actual.get('inner') == [width, height] and actual.get('dpr') == 1:
            return actual
        inner, outer = actual['inner'], actual['outer']
        session.call(session.driver.set_window_size, width + outer[0] - inner[0], height + outer[1] - inner[1])
    raise RuntimeError('Firefox could not establish exact requested viewport at DPR1')


def capture(session, out, name):
    payload = session.call(session.driver.get_screenshot_as_png)
    if not payload.startswith(b'\x89PNG\r\n\x1a\n'):
        raise RuntimeError('actual Firefox compositor PNG missing')
    file = out / (name + '.png')
    file.write_bytes(payload)
    state = session.evaluate("""(()=>{const r=globalThis.steelMothBackendRuntime,g=globalThis.game;return{
room:g?.room?.key,position:g?[g.x,g.y]:null,completed:g?[...g.state.completed]:[],
presentationBackend:r?.presentationBackend,completedFrames:r?.presenter?.completedFrames??null,
canvas:g?[g.canvas.width,g.canvas.height]:null,viewport:[innerWidth,innerHeight],dpr:devicePixelRatio}})()""")
    return {'file': file.name, 'sha256': sha(file), 'bytes': len(payload), **state}


def capability_status(navigator_gpu, runtime):
    presenter = runtime.get('webgpuPresenter') or {}
    completed = presenter.get('completedFrames')
    if (navigator_gpu and runtime.get('activeBackend') == 'webgpu' and
            runtime.get('presentationBackend') == 'webgpu' and presenter.get('ready') is True and
            presenter.get('closed') is False and type(completed) is int and completed > 0):
        return {'status': 'presented', 'reason': 'ordinary production presenter completed a presentation frame',
                'completedFrames': completed}
    raw_error = runtime.get('lastError') or {}
    error = raw_error if isinstance(raw_error, dict) else {'message': str(raw_error)}
    code = error.get('code')
    fallback = (runtime.get('activeBackend') == 'webgl2' and runtime.get('presentationBackend') == 'webgl2'
                and str(runtime.get('status', '')).startswith('fallback') and not presenter)
    if (fallback and error.get('name') == 'WebGPUCapabilityError' and error.get('capabilityUnavailable') is True and
            code in ('WEBGPU_API_UNAVAILABLE', 'WEBGPU_ADAPTER_UNAVAILABLE') and
            (code != 'WEBGPU_API_UNAVAILABLE' or not navigator_gpu)):
        return {'status': 'unavailable', 'code': code, 'reason': str(error.get('message', ''))[:1000]}
    message = str(runtime.get('fallbackReason') or '') + ' ' + str(error)
    return {'status': 'failed', 'reason': 'native presentation not established: ' + message[:1000]}


def validate_unsupported_startup(observation):
    """Only a typed null WebGL2 context plus a complete safe error UI qualifies."""
    failure = observation.get('failure') or {}
    runtime = observation.get('runtime') or {}
    checks = {
        'typedNullWebGL2Context': failure.get('schema') == 'steelmoth-startup-failure/v1' and
            failure.get('kind') == 'capability-unavailable' and failure.get('name') == 'RendererCapabilityError' and
            failure.get('code') == 'WEBGL2_CONTEXT_UNAVAILABLE',
        'ordinaryHttpDocument': failure.get('protocol') in ('http:', 'https:'),
        'visibleUnsupportedState': observation.get('startupState') == 'unsupported' and observation.get('ready') == '0',
        'reasonAndHelpVisible': bool(failure.get('message')) and bool(failure.get('help')) and
            failure['message'] in str(observation.get('text', '')) and failure['help'] in str(observation.get('text', '')),
        'noIncorrectFileAdvice': 'file://' not in str(failure.get('help', '')),
        'noGameplayOrNativeClaim': observation.get('gamePresent') is False and
            failure.get('nativePresentationObserved') is False and failure.get('gameplayStarted') is False,
        'noNativeSurfaceOrDevice': type(observation.get('nativeCanvases')) is int and observation['nativeCanvases'] == 0 and
            observation.get('nativeResourcesActive') is False and
            (not runtime or runtime.get('status') == 'closed'),
        'noUnhandledApplicationErrors': observation.get('errors') == [],
        'noBackendModuleError': observation.get('backendModuleError') is None,
    }
    return {'ok': all(checks.values()), 'checks': checks, 'boundary':
            'Safe ordinary startup rejection only; no gameplay, WebGL2 presentation or native WebGPU pass.'}


def compatibility_matrix(report):
    """Mandatory behavior and requested capability have independent outcomes."""
    source_ok = report.get('sourceUnchanged') is True and not report.get('sourceError')
    unsupported_startup = (report.get('unsupportedStartupBehavior') or {}).get('ok') is True
    ordinary = report.get('ordinaryBehaviorCompleted') is True
    behavior_ok = source_ok and (ordinary or unsupported_startup) and bool(report.get('captures'))
    capability = report.get('nativeCapability') or {}
    requested = report.get('configuration', {}).get('requestedBackend')
    native_presented = (capability.get('status') == 'presented' and
                        capability_status(report.get('navigatorGPU'), report.get('startupRuntime') or {}).get('status') == 'presented' and
                        any(capture.get('presentationBackend') == 'webgpu' and type(capture.get('completedFrames')) is int and capture['completedFrames'] > 0
                            for capture in report.get('captures') or []))
    requested_pass = (report.get('ok') is True and behavior_ok and ordinary and not unsupported_startup and
                      (requested != 'webgpu' or native_presented))
    unsupported = behavior_ok and (unsupported_startup or capability.get('status') == 'unavailable')
    return {
        'schema': 'steelmoth-compatibility-matrix/v1',
        'applicationBehavior': 'PASS' if behavior_ok else 'FAIL',
        'applicationBehaviorScope': 'unsupported-startup-ui' if unsupported_startup else
            ('nine-room-campaign' if report.get('configuration', {}).get('mode') == 'campaign' else 'controls-and-movement'),
        'requestedBackend': 'PASS' if requested_pass else ('UNSUPPORTED' if unsupported else 'FAIL'),
        'nativePresentation': 'NOT_REQUESTED' if requested != 'webgpu' else
            ('NOT_OBSERVED' if unsupported_startup else 'PASS' if requested_pass and native_presented
             else 'UNSUPPORTED' if unsupported and capability.get('status') == 'unavailable' else 'FAIL'),
        'gameplay': 'PASS' if ordinary and behavior_ok else 'NOT_OBSERVED',
        'sourceUnchanged': source_ok,
        'physicalAcceptance': False, 'visualAcceptance': False, 'performanceAcceptance': False,
        'boundary': 'UNSUPPORTED and NOT_OBSERVED are non-passes. Application error handling cannot establish renderer capability.'}


def finalize_compatibility(report):
    matrix = compatibility_matrix(report)
    report['compatibilityMatrix'] = matrix
    if report.get('ok') is True and matrix['requestedBackend'] != 'PASS':
        report['error'] = report.get('error') or 'Requested renderer evidence did not satisfy the compatibility matrix'
    report['ok'] = matrix['requestedBackend'] == 'PASS'
    return 0 if report['ok'] else 2 if matrix['requestedBackend'] == 'UNSUPPORTED' else 1


def run(args, out, report):
    from selenium import webdriver
    from selenium.webdriver.firefox.options import Options
    from selenium.webdriver.firefox.remote_connection import FirefoxRemoteConnection
    from selenium.webdriver.firefox.service import Service
    from selenium.webdriver.remote.client_config import ClientConfig
    import selenium

    root = args.root.resolve()
    binary, gecko = Path(args.browser).resolve(), Path(args.geckodriver).resolve()
    if not binary.is_file() or not gecko.is_file():
        raise RuntimeError('explicit installed Firefox and geckodriver executables are required')
    report['executables'] = {name: {'path': str(path), 'sha256': sha(path)}
                             for name, path in (('firefox', binary), ('geckodriver', gecko))}
    observer = observer_payload(root)
    report['observer'] = observer['identity']
    (out / 'observer-preload.js').write_bytes(observer['preload'])
    (out / 'observer-index.html').write_bytes(observer['index'])
    controller = (ROOT / 'tools/native_gameplay_campaign.js').read_text(encoding='utf-8')
    (out / 'injected-controller.js').write_bytes(controller.encode('utf-8'))
    handler = functools.partial(ObserverHandler, directory=str(root), observer=observer)
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    service = driver = session = profile = None
    started = time.monotonic()
    try:
        profile = tempfile.TemporaryDirectory(prefix='steelmoth-firefox-campaign-', ignore_cleanup_errors=True)
        options = Options()
        options.binary_location = str(binary)
        if args.window_mode == 'headless':
            options.add_argument('-headless')
        options.add_argument('-profile'); options.add_argument(profile.name)
        preferences = firefox_preferences(args.webgpu_preference_override, args.webgl_force_enabled)
        for key, value in preferences.items():
            options.set_preference(key, value)
        service = Service(executable_path=str(gecko), log_output=str(out / 'geckodriver.log'))
        if Path(service.path).resolve() != gecko:
            raise RuntimeError('Selenium environment changed the explicit geckodriver path')
        service.start()
        client = ClientConfig(remote_server_addr=service.service_url, timeout=60,
                              init_args_for_pool_manager={'init_args_for_pool_manager': {'retries': False}})
        connection = FirefoxRemoteConnection(service.service_url, client_config=client)
        driver = webdriver.Remote(command_executor=connection, options=options)
        session = FirefoxSession(driver, client, started + args.timeout)
        caps = driver.capabilities
        report['browser'] = {'kind': caps.get('browserName'), 'version': caps.get('browserVersion'),
                             'buildId': caps.get('moz:buildID'), 'processId': caps.get('moz:processID'),
                             'seleniumVersion': selenium.__version__, 'preferences': preferences,
                             'windowMode': args.window_mode, 'freshProfile': True, 'webdriverHttpRetries': False}
        if str(caps.get('browserName')).lower() != 'firefox' or not caps.get('moz:processID'):
            raise RuntimeError('owned native Firefox browser/process identity unavailable')
        report['viewportSetup'] = prepare_viewport(session, args.width, args.height)
        query = urllib.parse.urlencode({'rendererBackend': args.backend})
        report['localUrl'] = f'http://127.0.0.1:{server.server_port}/index.html?{query}'
        session.call(driver.set_page_load_timeout, min(60, session.remaining()))
        session.call(driver.get, report['localUrl'])
        startup = session.wait("(()=>{const body=document.body;if(globalThis.steelMothStartupFailure)return{failure:globalThis.steelMothStartupFailure};if(!globalThis.game && body?.querySelector('pre') && body.innerText.includes('could not start'))throw new Error('Ordinary game startup: '+body.innerText.slice(0,3000));return body?.dataset.ready==='1' && !!globalThis.game?.renderSceneBridge && !!globalThis.steelMothBackendRuntime?{ready:true}:false})()",
                     'ordinary Firefox game/bootstrap')
        if startup.get('failure'):
            report['startupFailure'] = startup['failure']
            # Observe eventual backend installation too: a late module must not
            # acquire an orphan device after the game rejected its context.
            observation = session.evaluate("""Promise.resolve(globalThis.steelMothBackendReady).then(()=>({
failure:globalThis.steelMothStartupFailure,ready:document.body?.dataset.ready||null,startupState:document.body?.dataset.startupState||null,
text:document.body?.innerText||'',gamePresent:!!globalThis.game,nativeCanvases:document.querySelectorAll('#webgpuPresentation').length,
nativeResourcesActive:!!(globalThis.steelMothBackendRuntime?.manager||globalThis.steelMothBackendRuntime?.presenter||globalThis.steelMothBackendRuntime?.infrastructure),
runtime:globalThis.steelMothBackendRuntime?.diagnostics?.()||null,errors:globalThis.__smNativeCampaignErrors||[],backendModuleError:globalThis.steelMothBackendRuntimeError||null}))""")
            report['startupObservation'] = observation
            report['unsupportedStartupBehavior'] = validate_unsupported_startup(observation)
            report['captures'].append(capture(session, out, '00-ordinary-startup-unavailable'))
            if not report['unsupportedStartupBehavior']['ok']:
                raise RuntimeError('ordinary startup failure did not satisfy the mandatory unsupported-environment contract')
            report['nativeCapability'] = {'status': 'not-observed', 'reason': 'WebGL2 bootstrap unavailable before native selection'} if args.backend == 'webgpu' else {'status': 'not-requested', 'reason': 'independent compatibility campaign'}
            report['requestedBackendPassed'] = False
            report['error'] = startup['failure']['message']
            return
        if args.backend == 'webgpu':
            session.wait("""(()=>{const r=steelMothBackendRuntime;return (r.presentationBackend==='webgpu'&&r.presenter?.completedFrames>0)||String(r.status).startsWith('fallback')})()""",
                         'ordinary Firefox native presentation or explicit fallback')
        report['startupRuntime'] = session.evaluate('steelMothBackendRuntime.diagnostics()')
        report['navigatorGPU'] = session.evaluate('!!navigator.gpu')
        report['nativeCapability'] = capability_status(report['navigatorGPU'], report['startupRuntime']) if args.backend == 'webgpu' else {
            'status': 'not-requested', 'reason': 'independent compatibility campaign'}
        status = report['nativeCapability']['status']
        if status == 'failed':
            raise RuntimeError(report['nativeCapability']['reason'])
        expected = 'webgpu' if args.backend == 'webgpu' and status == 'presented' else 'webgl2'
        report['configuration']['actualCampaignBackend'] = expected
        report['adapter'] = session.evaluate("""(()=>{const r=steelMothBackendRuntime,gl=game.renderer.gl,e=gl.getExtension('WEBGL_debug_renderer_info');return{
webgpu:r.manager?.diagnostics?.().adapterInfo??null,isFallbackAdapter:r.manager?.adapter?.info?.isFallbackAdapter??r.manager?.adapter?.isFallbackAdapter??null,
webgl2:e?gl.getParameter(e.UNMASKED_RENDERER_WEBGL):null}})()""")
        session.evaluate(controller)
        session.evaluate("globalThis.nativeCampaign=new NativeGameplayCampaign(" + json.dumps({
            'backend': expected, 'renderEverySteps': args.render_every_steps, 'frameTimeoutMs': 60000}) + ");nativeCampaign.start()")
        report['captures'].append(capture(session, out, '00-ordinary-startup-' + expected))
        report['controlsAndMovement'] = session.evaluate('nativeCampaign.modalAndInputChecks()')
        report['captures'].append(capture(session, out, '00-controls-and-movement-' + expected))
        if args.mode == 'campaign':
            for index in range(9):
                checkpoint = session.evaluate(f'nativeCampaign.room({index})')
                write_json(out / f'{index + 1:02d}-{checkpoint["key"]}.json', checkpoint)
                report['captures'].append(capture(session, out, f'{index + 1:02d}-{checkpoint["key"]}'))
                report['campaignPartial'] = session.evaluate('nativeCampaign.report')
                write_json(out / 'report.json', report)
                if index < 8:
                    session.evaluate('nativeCampaign.next()')
            report['editor'] = session.evaluate('nativeCampaign.editorRoundTrip()')
            report['captures'].append(capture(session, out, '10-editor-restored'))
            report['campaign'] = session.evaluate('nativeCampaign.finish()')
            report.pop('campaignPartial', None)
            failures = validate_campaign(report['campaign'], expected)
            if failures:
                raise RuntimeError('; '.join(failures))
        if expected == 'webgpu':
            report['switchToWebGL2'] = session.evaluate("nativeCampaign.switchBackend('webgl2')")
            report['captures'].append(capture(session, out, '11-explicit-webgl2-fallback'))
            report['switchToWebGPU'] = session.evaluate("nativeCampaign.switchBackend('webgpu')")
            report['captures'].append(capture(session, out, '12-restored-webgpu'))
            for width, height, label in ((max(450, args.width // 2), max(300, args.height // 2), 'resize-small'),
                                         (args.width, args.height, 'resize-restored')):
                prepare_viewport(session, width, height)
                result = session.evaluate('nativeCampaign.render(' + json.dumps(label) + ')')
                if result['canvas'] != [width, height]:
                    raise RuntimeError('Firefox native resize extent mismatch')
                report[label] = result
            report['deviceLoss'] = session.evaluate('nativeCampaign.deviceLoss()')
            report['captures'].append(capture(session, out, '13-actual-device-loss-fallback'))
        if args.mode == 'campaign':
            session.call(driver.refresh)
            session.wait("document.body?.dataset.ready==='1' && !!globalThis.game && game.state.completed.size===27",
                         'Firefox fresh bootstrap loading completed save')
            progress = session.evaluate("({room:game.room.index,completed:[...game.state.completed],collectibles:[...game.state.moths],companions:[...game.state.robots],released:[...game.state.released],errors:game.frameErrorCount})")
            report['reloadedProgress'] = progress
            if progress['room'] != 8 or len(progress['completed']) != 27 or len(progress['collectibles']) != 9 or 'mote' not in progress['released'] or progress['errors']:
                raise RuntimeError('Firefox completed campaign failed fresh-bootstrap persistence')
        report['javascriptErrors'] = session.evaluate('globalThis.__smNativeCampaignErrors||[]')
        if report['javascriptErrors']:
            raise RuntimeError('unexpected Firefox JavaScript errors')
        report['fallbackGameplayPassed'] = expected == 'webgl2'
        report['fallbackGameplayScope'] = ('nine-room-campaign' if args.mode == 'campaign' else 'controls-and-movement') if expected == 'webgl2' else None
        report['ordinaryBehaviorCompleted'] = True
        report['requestedBackendPassed'] = args.backend != 'webgpu' or status == 'presented'
        report['ok'] = report['requestedBackendPassed']
        if not report['ok']:
            report['error'] = report['nativeCapability']['reason']
    except Exception:
        if session:
            try:
                session.deadline = time.monotonic() + 10
                report['failureState'] = session.evaluate("({runtime:globalThis.steelMothBackendRuntime?.diagnostics?.(),game:globalThis.game?.diagnostics?.(),campaign:globalThis.nativeCampaign?.report,errors:globalThis.__smNativeCampaignErrors||[],consoleErrors:globalThis.__smNativeFirefoxConsole||[],document:{ready:document.body?.dataset.ready||null,title:document.title,text:(document.body?.innerText||'').slice(0,6000),navigatorGPU:!!navigator.gpu}})")
                report['captures'].append(capture(session, out, 'failure-preserved'))
            except Exception as error:
                report['failureCaptureError'] = str(error)
        raise
    finally:
        if driver:
            try:
                if session:
                    session.client.timeout = 5
                driver.quit()
                report['webdriverSessionQuit'] = True
            except Exception as error:
                report['driverQuitError'] = str(error)
        if service:
            try:
                service.stop()
            except Exception as error:
                report['serviceStopError'] = str(error)
            report['geckodriverExited'] = service.process is None or service.process.poll() is not None
        server.shutdown(); server.server_close()
        if profile:
            profile.cleanup()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--root', type=Path, default=ROOT)
    parser.add_argument('--browser', required=True)
    parser.add_argument('--geckodriver', required=True)
    parser.add_argument('--backend', choices=('webgpu', 'webgl2', 'auto'), default='webgpu')
    parser.add_argument('--mode', choices=('presentation', 'campaign'), default='campaign')
    parser.add_argument('--window-mode', choices=('headless', 'windowed'), default='headless')
    parser.add_argument('--webgpu-preference-override', action='store_true')
    parser.add_argument('--webgl-force-enabled', action='store_true', help='Explicit non-stock diagnostic preference for GPU-less context creation; never physical or stock-browser acceptance')
    parser.add_argument('--width', type=int, default=960)
    parser.add_argument('--height', type=int, default=540)
    parser.add_argument('--timeout', type=int, default=1800)
    parser.add_argument('--render-every-steps', type=int, default=120)
    args = parser.parse_args()
    if not 450 <= args.width <= 3840 or not 300 <= args.height <= 2160 or not 30 <= args.timeout <= 3600 or not 1 <= args.render_every_steps <= 600:
        parser.error('extent 450..3840 by 300..2160, timeout 30..3600, render interval 1..600 required')
    out, root = args.out.resolve(), args.root.resolve()
    if out.exists():
        parser.error('--out must be new; preserve earlier attempts')
    out.mkdir(parents=True)
    report = {'schema': 'steelmoth-native-gameplay-firefox/v2', 'ok': False, 'captures': [],
              'configuration': {'requestedBackend': args.backend, 'mode': args.mode,
                                'width': args.width, 'height': args.height, 'dpr': 1,
                                'webgpuPreferenceOverride': args.webgpu_preference_override,
                                'webglForceEnabled': args.webgl_force_enabled,
                                'stockGraphicsPreferences': not (args.webgpu_preference_override or args.webgl_force_enabled)},
              'host': {'platform': platform.platform(), 'processor': platform.processor()},
              'physicalAcceptance': False, 'visualAcceptance': False, 'performanceAcceptance': False,
              'boundary': 'Actual installed Firefox, ordinary index and authored campaign. No forced physical claims. Requested renderer unavailability is a non-pass; its mandatory error/fallback behavior is separate. Guarded physical Firefox tools remain separate and unchanged.'}
    started = time.monotonic()
    extras = ('run_native_gameplay_firefox.py',)
    try:
        report['source'] = source_identity(root, extras)
        run(args, out, report)
    except Exception as error:
        report['error'] = str(error)
        report['ok'] = False
    finally:
        try:
            report['sourceAfter'] = source_identity(root, extras)
            report['sourceUnchanged'] = source_equal(report.get('source') or {}, report['sourceAfter'])
            if not report['sourceUnchanged']:
                report['ok'] = False
                report['sourceError'] = 'source changed during Firefox execution'
        except Exception as error:
            report['ok'] = False; report['sourceError'] = str(error)
        report['durationSeconds'] = time.monotonic() - started
        log = out / 'geckodriver.log'
        report['browserLogTail'] = log.read_text(errors='replace')[-6000:] if log.is_file() else ''
        finalize_compatibility(report)
        write_json(out / 'compatibility-matrix.json', report['compatibilityMatrix'])
        write_json(out / 'report.json', report)
        files = sorted(p for p in out.rglob('*') if p.is_file() and p.name != 'SHA256SUMS.txt')
        (out / 'SHA256SUMS.txt').write_text(''.join(f'{sha(p)}  {p.relative_to(out).as_posix()}\n' for p in files), encoding='utf-8')
    failure = report.get('failureState') or {}
    campaign = report.get('campaign') or (report.get('failureState') or {}).get('campaign') or {}
    print('NATIVE_FIREFOX_GAMEPLAY_JSON ' + json.dumps({
        'ok': report['ok'], 'sourceCommit': (report.get('source') or {}).get('commit'),
        'sourceUnchanged': report.get('sourceUnchanged'), 'browser': report.get('browser'),
        'configuration': report['configuration'], 'adapter': report.get('adapter'),
        'nativeCapability': report.get('nativeCapability'), 'fallbackGameplayPassed': report.get('fallbackGameplayPassed', False),
        'compatibilityMatrix': report['compatibilityMatrix'], 'fallbackGameplayScope': report.get('fallbackGameplayScope'),
        'rooms': len(campaign.get('rooms') or []), 'objectives': len(campaign.get('objectives') or []),
        'captures': len(report['captures']), 'error': str(report.get('error', report.get('sourceError', '')))[:4000],
        'bootstrapDocument': failure.get('document'),
        'pageConsoleErrors': (failure.get('consoleErrors') or [])[-8:],
        'browserLogTail': report['browserLogTail'],
        'recentChecks': [{'name': item.get('name'), 'ok': item.get('ok')} for item in (campaign.get('checks') or [])[-12:]]}), flush=True)
    return 0 if report['ok'] else 2 if report['compatibilityMatrix']['requestedBackend'] == 'UNSUPPORTED' else 1


if __name__ == '__main__':
    raise SystemExit(main())
