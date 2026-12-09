#!/usr/bin/env python3
"""Capture the ordinary nine-room game through real WebGPU or WebGL2.

This is correctness/playability regression. Software-adapter durations do not
qualify physical performance, and captured pictures do not approve art quality.
"""
from __future__ import annotations

import argparse
import base64
import datetime as dt
import functools
import hashlib
import http.server
import json
import os
from pathlib import Path
import platform
import subprocess
import tempfile
import threading
import time
import urllib.parse


ROOT = Path(__file__).resolve().parents[1]
PRELOAD = r"""'use strict';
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
"""


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def write_json(path, value):
    Path(path).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n', encoding='utf-8')



def start_stage_diagnostics(cdp, url, out, client_type):
    """Observe protocol phases and scalar state; never fence or change GPU work."""
    stopped, lock = threading.Event(), threading.Lock()
    path = out / 'observer-stages.jsonl'
    serial = 0
    original_call = cdp.call
    def record(value):
        value = {'utc': dt.datetime.now(dt.timezone.utc).isoformat(), **value}
        with lock, path.open('a', encoding='utf-8') as stream:
            stream.write(json.dumps(value, allow_nan=False) + '\n')
    def call(method, params=None):
        nonlocal serial
        params = params or {}
        expression = str(params.get('expression', ''))
        traced = method in ('Page.navigate', 'Page.captureScreenshot') or (
            method == 'Runtime.evaluate' and any(token in expression for token in
                ('nativeCampaign', 'nativeEffectCapture', 'SteelMothNativeEffectCapture')))
        if not traced:
            return original_call(method, params)
        serial += 1
        ident, began = serial, time.monotonic()
        record({'kind':'call-enter', 'id':ident, 'method':method,
                'expression':expression[:300], 'expressionBytes':len(expression.encode('utf-8'))})
        try:
            result = original_call(method, params)
            record({'kind':'call-complete', 'id':ident, 'seconds':time.monotonic()-began})
            return result
        except Exception as error:
            record({'kind':'call-error', 'id':ident, 'seconds':time.monotonic()-began,
                    'error':str(error)[:2000]})
            raise
    cdp.call = call
    snapshot = """(()=>{const r=globalThis.steelMothBackendRuntime,p=r?.presenter,c=globalThis.nativeEffectCapture;return {ready:document.body?.dataset.ready||null,backend:r?.presentationBackend||null,status:r?.status||null,room:globalThis.game?.room?.key||null,rendering:p?.rendering??null,pending:!!p?.pending,submittedFrames:p?.submittedFrames??null,completedFrames:p?.completedFrames??null,waitingForGPU:p?.waitingForGPU??null,capturePhase:c?.report?.phase||null,lastError:p?.lastError?String(p.lastError).slice(0,1000):null}})()"""
    def heartbeat():
        client = None
        try:
            while not stopped.wait(15):
                try:
                    if client is None:
                        client = client_type(url, timeout=3)
                    record({'kind':'read-only-heartbeat', 'state':client.evaluate(snapshot)})
                except Exception as error:
                    record({'kind':'read-only-heartbeat-error', 'error':str(error)[:1000]})
                    if client:
                        try: client.ws.close()
                        except Exception: pass
                    client = None
        finally:
            if client:
                try: client.ws.close()
                except Exception: pass
    thread = threading.Thread(target=heartbeat, daemon=True)
    thread.start()
    record({'kind':'observer-start', 'boundary':'Diagnostic scalar reads and protocol phase logging only. No producer fences, scene edits, quality changes or performance acceptance.'})
    def close():
        stopped.set(); thread.join(timeout=4)
        record({'kind':'observer-stop', 'heartbeatStopped':not thread.is_alive()})
    return close


def source_identity(root, extra_observers=()):
    def git(*args):
        result = subprocess.run(['git', '-C', str(root), *args], capture_output=True,
                                text=True, timeout=30, check=True)
        return result.stdout.strip()
    files = {p for pattern in ('engine/*.js', 'game_data/*.json', 'assets/generated/**/*', 'icons/**/*')
             for p in root.glob(pattern) if p.is_file()}
    files.update(root / name for name in ('index.html', 'style.css', 'webapp.js', 'sw.js',
                                        'manifest.webmanifest', 'DEPLOYMENT_MANIFEST.json', 'game_manifest.json', 'WEBAPP_VERSION.txt'))
    result = {'runtimeFileSha256': {p.relative_to(root).as_posix(): sha(p) for p in sorted(files)},
              'observerSha256': {name: sha(ROOT / 'tools' / name) for name in
                                ('native_gameplay_campaign.js', 'run_native_gameplay_campaign.py') + tuple(extra_observers)},
              'boundary': 'Runtime asset hashes identify the exact served candidate; observer hashes identify the injected controller and runner. No fixture scene is substituted.'}
    verified_checkout = False
    try:
        if Path(git('rev-parse', '--show-toplevel')).resolve() == Path(root).resolve():
            result.update(commit=git('rev-parse', 'HEAD'), tree=git('rev-parse', 'HEAD^{tree}'),
                          status=git('status', '--porcelain=v1', '--untracked-files=all'))
            verified_checkout = True
    except subprocess.CalledProcessError:
        pass
    if not verified_checkout:
        result.update(commit=None, tree=None, status='extracted runtime; file hashes authoritative')
        external = root / 'NATIVE_SOURCE_IDENTITY.json'
        embedded = root / 'EVALUATOR_SOURCE.json'
        if external.is_file():
            manifest = json.loads(external.read_text(encoding='utf-8'))
            if manifest.get('schema') != 'steelmoth-runtime-snapshot/v1' or manifest.get('repository') != 'techrote/steelmoth':
                raise ValueError('unrecognized external runtime identity manifest')
            for key in ('commit', 'tree'):
                value = manifest.get(key)
                if not isinstance(value, str) or len(value) != 40 or any(c not in '0123456789abcdef' for c in value):
                    raise ValueError('external runtime identity missing exact ' + key)
            for name, expected in result['runtimeFileSha256'].items():
                recorded = (manifest.get('files') or {}).get(name) or {}
                payload = (root / name).read_bytes()
                blob = hashlib.sha1(b'blob ' + str(len(payload)).encode('ascii') + b'\0' + payload).hexdigest()
                if recorded.get('sha256') != expected or recorded.get('gitBlobSha1') != blob:
                    raise ValueError('external Git blob/runtime identity mismatch: ' + name)
            result.update(commit=manifest['commit'], tree=manifest['tree'],
                          status='external GitHub tree/blob manifest; no local Git checkout',
                          identityManifestSha256=sha(external),
                          sourceProvenance={'kind':'externally-verified-runtime-snapshot',
                                            'manifest':'NATIVE_SOURCE_IDENTITY.json',
                                            'runtimeFilesVerified':len(result['runtimeFileSha256']),
                                            'boundary':'Exact runtime bytes checked against supplied Git blob identities. Commit/tree association was verified externally, not inferred from a local Git repository.'})
        elif embedded.is_file():
            manifest = json.loads(embedded.read_text(encoding='utf-8'))
            source = manifest.get('source') or {}
            if manifest.get('schema') != 'steelmoth-native-evaluator/v1':
                raise ValueError('unrecognized embedded evaluator identity')
            for name, expected in result['runtimeFileSha256'].items():
                if (source.get('fileSha256') or {}).get(name) != expected:
                    raise ValueError('extracted evaluator/runtime source mismatch: ' + name)
            result.update(commit=source.get('commit'), tree=source.get('tree'),
                          status='extracted evaluator; embedded exact-source runtime hashes verified',
                          identityManifestSha256=sha(embedded),
                          sourceProvenance={'kind':'verified-extracted-evaluator','manifest':'EVALUATOR_SOURCE.json'})
    return result


def source_equal(before, after):
    return all(before.get(key) == after.get(key) for key in ('commit', 'tree', 'runtimeFileSha256', 'observerSha256', 'identityManifestSha256'))


def validate_campaign(payload, requested):
    """Validate semantic completion; a renderer-only success cannot pass."""
    errors = []
    if payload.get('schema') != 'steelmoth-native-gameplay-campaign/v1' or payload.get('ok') is not True:
        errors.append('gameplay report is not an explicit successful campaign')
    rooms = payload.get('rooms') or []
    if [r.get('index') for r in rooms] != list(range(9)):
        errors.append('exactly nine sequential authored room results are required')
    objectives = payload.get('objectives') or []
    identifiers = [item.get('id') for item in objectives]
    expected = [item for room in payload.get('authoredRooms') or [] for item in room.get('objectives') or []]
    if len(identifiers) != 27 or len(set(identifiers)) != 27 or identifiers != expected:
        errors.append('all 27 authored objective events in order are required')
    transitions = payload.get('transitions') or []
    if [(t.get('from'), t.get('to')) for t in transitions] != [(i, i + 1) for i in range(8)]:
        errors.append('all eight real forward-door transitions are required')
    if len(payload.get('collectibles') or []) != 9:
        errors.append('all nine authored fragments are required')
    checks = payload.get('checks') or []
    if len(checks) < 70 or any(c.get('ok') is not True for c in checks):
        errors.append('complete passing gameplay assertions are required')
    initial = payload.get('initial') or {}
    if (initial.get('runtime') or {}).get('presentationBackend') != requested:
        errors.append('initial ordinary-game presentation must use the requested backend')
    for room in rooms:
        runtime = (room.get('snapshot') or {}).get('runtime') or {}
        if runtime.get('presentationBackend') != requested:
            errors.append('campaign room silently fell back from requested backend')
        if runtime.get('autoWebGPUEnabled') is not False:
            errors.append('Auto admission policy changed')
    for name in ('physicalAcceptance', 'visualAcceptance', 'performanceAcceptance'):
        if payload.get(name) is not False:
            errors.append('campaign cannot manufacture ' + name)
    return errors


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


def wait(cdp, expression, deadline, label, fail_on_fallback=False):
    # A single Runtime.evaluate must obey this stage's bound as well as the
    # overall browser deadline. Restore it for failure capture and cleanup.
    previous_deadline = cdp.deadline
    cdp.deadline = min(previous_deadline, deadline) if previous_deadline is not None else deadline
    try:
        while time.monotonic() < cdp.deadline:
            state = cdp.evaluate(expression)
            if state:
                return state
            if fail_on_fallback:
                backend = cdp.evaluate("globalThis.steelMothBackendRuntime?.diagnostics?.()||null")
                if backend and str(backend.get('status', '')).startswith('fallback'):
                    raise RuntimeError('Requested presentation failed during startup: ' + json.dumps({
                        key: backend.get(key) for key in ('requestedBackend', 'activeBackend', 'presentationBackend',
                        'status', 'fallbackReason', 'lastError', 'failureSnapshotCount')}))
            time.sleep(.1)
        raise TimeoutError('Timed out: ' + label)
    finally:
        cdp.deadline = previous_deadline


def capture(cdp, out, name):
    screenshot = cdp.call('Page.captureScreenshot', {'format': 'png', 'fromSurface': True})
    raw = base64.b64decode(screenshot.get('data', ''), validate=True)
    if not raw.startswith(b'\x89PNG\r\n\x1a\n'):
        raise RuntimeError('Actual browser capture missing for ' + name)
    path = out / (name + '.png')
    path.write_bytes(raw)
    metadata = cdp.evaluate("(()=>{const r=steelMothBackendRuntime,g=game;return {room:g.room.key,position:[g.x,g.y],completed:[...g.state.completed],presentationBackend:r.presentationBackend,completedFrames:r.presenter?.completedFrames??null,canvas:[g.canvas.width,g.canvas.height],dpr:devicePixelRatio}})()")
    return {'file': path.name, 'sha256': sha(path), 'bytes': len(raw), **metadata}


# Explicit environment profiles; chosen by the independent two-canvas interop
# diagnostic before ordinary gameplay. These flags never change game settings.
SOFTWARE_PROFILES = {
    'baseline': ['--use-angle=swiftshader'],
    'forced-webgpu': ['--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader'],
    'swiftshader-vulkan': ['--use-angle=swiftshader', '--use-vulkan=swiftshader', '--enable-features=Vulkan'],
    'vulkan': ['--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan',
               '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader', '--disable-vulkan-surface'],
    'vulkan-from-angle': ['--use-gl=angle', '--use-angle=swiftshader',
                         '--enable-features=Vulkan,VulkanFromANGLE',
                         '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader',
                         '--disable-vulkan-surface'],
}



NATIVE_EFFECT_ALL = {'gtao': 'Medium', 'ssgi': 'Medium', 'atmosphere': 'Medium',
                     'waterLighting': True, 'foliageLighting': True,
                     'shadowEdges': 'Detail', 'presentationGrade': 'Night'}
NATIVE_EFFECT_QUERY = {'gtao': 'webgpuGTAO', 'ssgi': 'webgpuSSGI', 'atmosphere': 'webgpuAtmosphere',
                       'waterLighting': 'webgpuWaterLighting', 'foliageLighting': 'webgpuFoliageLighting',
                       'shadowEdges': 'webgpuShadowEdges', 'presentationGrade': 'webgpuPresentationGrade'}


def native_effect_checkpoint(cdp, profile, label):
    result = cdp.evaluate("""(()=>{const runtime=globalThis.steelMothWebGPUEffectsRuntime;
      const effects=globalThis.steelMothBackendRuntime?.presenter?.effects;
      return {settings:runtime?.settings?.()||null,diagnostics:effects?.diagnostics?.()||null,
        allocated:Object.fromEntries(['gtao','temporal','ssgi','atmosphere'].map(name=>
          [name,!!effects?.[name]&&!effects[name].closed]))}})()""")
    if profile == 'all' and (result.get('settings') != NATIVE_EFFECT_ALL or
                            not all(result.get('allocated', {}).get(name) for name in ('gtao', 'temporal', 'ssgi', 'atmosphere'))):
        raise RuntimeError(label + ': requested all-effects resources are not active: ' + json.dumps(result))
    return {'label': label, **result}


def validate_effect_capture(payload):
    """Reject missing, nonmatching or overstated native effect evidence."""
    errors = []
    expected = {
        'original': {'gtao': 'Off', 'ssgi': 'Off', 'atmosphere': 'Off', 'waterLighting': False, 'foliageLighting': False, 'shadowEdges': 'Soft', 'presentationGrade': 'Original'},
        'night': {'gtao': 'Off', 'ssgi': 'Off', 'atmosphere': 'Off', 'waterLighting': False, 'foliageLighting': False, 'shadowEdges': 'Soft', 'presentationGrade': 'Night'},
    }
    baseline = expected['night']
    for name, change in (
        ('shadow-raw', {'shadowEdges': 'Raw'}), ('shadow-detail', {'shadowEdges': 'Detail'}),
        ('shadow-soft', {}), ('gtao-only', {'gtao': 'Medium'}), ('ssgi-only', {'ssgi': 'Medium'}),
        ('water-only', {'waterLighting': True}), ('foliage-only', {'foliageLighting': True}),
        ('ssgi-water', {'ssgi': 'Medium', 'waterLighting': True}),
        ('ssgi-foliage', {'ssgi': 'Medium', 'foliageLighting': True}),
        ('atmosphere-only', {'atmosphere': 'Medium'}),
        ('all-effects', {'gtao': 'Medium', 'ssgi': 'Medium', 'atmosphere': 'Medium', 'waterLighting': True, 'foliageLighting': True, 'shadowEdges': 'Detail'}),
    ):
        expected[name] = {**baseline, **change}
    if payload.get('schema') != 'steelmoth-native-effects-capture/v1' or payload.get('ok') is not True or payload.get('controlsRestored') is not True:
        errors.append('complete native capture and restored controls required')
    for name in ('physicalAcceptance', 'visualAcceptance', 'performanceAcceptance'):
        if payload.get(name) is not False:
            errors.append('capture cannot assert ' + name)
    identity = payload.get('identity') or {}
    for key in ('sceneSha256', 'gameplaySha256', 'graphicsSha256', 'frozenHDRSha256', 'foliageFrameSha256'):
        value = identity.get(key)
        if not isinstance(value, str) or len(value) != 64 or any(c not in '0123456789abcdef' for c in value):
            errors.append('missing exact input hash ' + key)
    def water_coverage(evidence, label):
        evidence = evidence or {}
        output = evidence.get('output') or {}
        lifecycle = evidence.get('lifecycle') or {}
        if evidence.get('schema') != 'steelmoth-native-water-coverage/v1':
            errors.append('actual production water coverage evidence missing: ' + label)
        if evidence.get('room') != identity.get('room') or evidence.get('fieldRoomId') != identity.get('room'):
            errors.append('water room identity changed: ' + label)
        if evidence.get('logicalExtent') != identity.get('logicalExtent') or output.get('nativeExtent') != identity.get('extent'):
            errors.append('water logical/native extent changed: ' + label)
        for key in ('sourceMaskSha256', 'fieldMaskSha256', 'sourceRGBASha256'):
            value = evidence.get(key)
            if not isinstance(value, str) or len(value) != 64 or any(c not in '0123456789abcdef' for c in value):
                errors.append('water coverage input hash missing: ' + label + '/' + key)
        value = output.get('sha256')
        if not isinstance(value, str) or len(value) != 64 or any(c not in '0123456789abcdef' for c in value):
            errors.append('actual water output hash missing: ' + label)
        if evidence.get('sourceMaskSha256') != evidence.get('fieldMaskSha256') or evidence.get('mismatches') != 0 or evidence.get('nonBinaryPixels') != 0:
            errors.append('authored mask and native water field disagree: ' + label)
        if evidence.get('sourcePixels') != evidence.get('fieldPixels') or evidence.get('sourceBounds') != evidence.get('fieldBounds'):
            errors.append('native water coverage is missing or misplaced: ' + label)
        for key in ('sourcePixels', 'fieldPixels'):
            if type(evidence.get(key)) is not int or evidence[key] < 0:
                errors.append('invalid water pixel count: ' + label + '/' + key)
        for key in ('visiblePixels', 'expectedPixels', 'boundaryRoundoffPixels'):
            if type(output.get(key)) is not int or output[key] < 0:
                errors.append('invalid actual water output count: ' + label + '/' + key)
        if any(output.get(key) != 0 for key in ('outsideMaskPixels', 'nonfiniteComponents', 'negativeAlphaPixels')):
            errors.append('actual water output leaks outside authored coverage or is invalid: ' + label)
        if lifecycle.get('unchanged') is not True or type(lifecycle.get('completedFrames')) is not int or lifecycle.get('completedFrames', 0) < 1 or lifecycle.get('completedFrames') != lifecycle.get('submittedFrames'):
            errors.append('water readback did not hold one completed production frame: ' + label)
        if identity.get('room') == 'wet_relay' and not (type(evidence.get('sourcePixels')) is int and evidence['sourcePixels'] > 0 and type(output.get('visiblePixels')) is int and output['visiblePixels'] > 0):
            errors.append('Wet Relay requires authored water and actual nonzero production alpha: ' + label)
    water_coverage(identity.get('waterCoverage'), 'frozen source')
    cases = payload.get('cases') or []
    if [item.get('name') for item in cases] != list(expected):
        errors.append('all thirteen native option cases, including dependent receiver pairs, required in order')
    for item in cases:
        name = item.get('name')
        if item.get('options') != expected.get(name) or item.get('completedFrames') != 3:
            errors.append('incorrect option isolation or completed frames: ' + str(name))
        if item.get('extent') != identity.get('extent') or item.get('quality') != identity.get('quality'):
            errors.append('native extent or quality changed: ' + str(name))
        if item.get('foliageFrameSha256') != identity.get('foliageFrameSha256'):
            errors.append('native consumed foliage differs from frozen gameplay authority: ' + str(name))
        water_coverage(item.get('waterCoverage'), str(name))
        for key in ('sourceMaskSha256', 'fieldMaskSha256', 'sourceRGBASha256', 'fieldRevision', 'logicalExtent'):
            if (item.get('waterCoverage') or {}).get(key) != (identity.get('waterCoverage') or {}).get(key):
                errors.append('water source changed across matched cases: ' + str(name) + '/' + key)
        for key in ('sceneSha256', 'gameplaySha256', 'graphicsSha256'):
            if item.get(key) != identity.get(key):
                errors.append('input changed across native cases: ' + str(name) + '/' + key)
        option_hash = hashlib.sha256(json.dumps(item.get('options'), sort_keys=True, separators=(',', ':')).encode()).hexdigest()
        if item.get('optionsSha256') != option_hash:
            errors.append('native option fingerprint mismatch: ' + str(name))
        if not (item.get('capture') or {}).get('sha256'):
            errors.append('actual compositor capture missing: ' + str(name))
        allocation = {'gtao': item.get('options', {}).get('gtao') != 'Off',
                      'temporal': item.get('options', {}).get('gtao') != 'Off',
                      'ssgi': item.get('options', {}).get('ssgi') != 'Off',
                      'atmosphere': item.get('options', {}).get('atmosphere') != 'Off'}
        for producer, required in allocation.items():
            state = (item.get('producerLifecycle') or {}).get(producer) or {}
            if state.get('expected') is not required or state.get('allocated') is not required:
                errors.append('optional producer allocation evidence missing: ' + str(name) + '/' + producer)
            if required and (state.get('valid') is not True or state.get('closed') is not False):
                errors.append('enabled optional producer is not live: ' + str(name) + '/' + producer)
            if not required and state.get('retiredWhenOff') is not True:
                errors.append('Off optional producer retirement evidence missing: ' + str(name) + '/' + producer)
    by_name = {item.get('name'): item for item in cases}
    receiver = (by_name.get('ssgi-foliage') or {}).get('foliageReceiverEvidence') or {}
    rows = receiver.get('rows') or []
    if receiver.get('schema') != 'steelmoth-native-foliage-receiver-evidence/v1' or receiver.get('inspectedCount') != len(rows) or len(rows) > 16:
        errors.append('bounded actual foliage receiver readback missing')
    if receiver.get('sourceBefore') != receiver.get('sourceAfter') or not receiver.get('sourceBefore'):
        errors.append('foliage receiver source changed during readback')
    consumed = receiver.get('consumedFrame') or {}
    for key in ('timeSeconds', 'descriptorSignature', 'descriptorKey', 'quality', 'roomId', 'source'):
        if consumed.get(key) != (identity.get('foliageFrame') or {}).get(key):
            errors.append('foliage receiver consumed authority mismatch: ' + key)
    if identity.get('room') == 'wet_relay' and not (type(receiver.get('count')) is int and receiver['count'] > 0 and type(receiver.get('eligibleCount')) is int and receiver['eligibleCount'] > 0 and rows):
        errors.append('Wet Relay requires actual eligible foliage receiver evidence; a neutral contribution remains valid')
    for receiver in ('ssgi-water', 'ssgi-foliage'):
        source = (by_name.get(receiver) or {}).get('ssgiOpaqueInput') or {}
        reference = (by_name.get('ssgi-only') or {}).get('ssgiOpaqueInput') or {}
        value = source.get('sha256')
        if not isinstance(value, str) or len(value) != 64 or any(c not in '0123456789abcdef' for c in value):
            errors.append('dependent receiver lacks actual SSGI input hash: ' + receiver)
        if source != reference:
            errors.append('dependent receiver changed its opaque SSGI source: ' + receiver)
    grades = payload.get('gradePairs') or []
    if [item.get('name') for item in grades] != ['grade-original', 'grade-night']:
        errors.append('Original/Night optical pair missing')
    for item in grades:
        mode = 'Original' if item.get('name') == 'grade-original' else 'Night'
        if item.get('kind') != 'frozen-HDR-production-post-and-all-overlays' or (item.get('options') or {}).get('presentationGrade') != mode:
            errors.append('optical pair mode or production stage identity mismatch')
        for key in ('sceneSha256', 'gameplaySha256', 'graphicsSha256'):
            if item.get(key) != identity.get(key):
                errors.append('optical pair source changed: ' + key)
        if item.get('frozenHDRSha256') != identity.get('frozenHDRSha256') or item.get('queueCompleted') is not True:
            errors.append('optical pair did not use one completed identical HDR source')
        if not (item.get('capture') or {}).get('sha256'):
            errors.append('optical pair actual capture missing')
    return errors


def effect_image_differences(payload, out):
    from PIL import Image
    import numpy as np
    def pixels(item):
        return np.asarray(Image.open(out / item['capture']['file']).convert('RGB'), dtype=np.int16)
    cases = {item['name']: item for item in payload['cases']}
    result = {}
    for name, item in cases.items():
        reference = 'ssgi-only' if name in ('ssgi-water', 'ssgi-foliage') else 'night'
        baseline = pixels(cases[reference])
        current = pixels(item)
        if current.shape != baseline.shape:
            raise RuntimeError('effect screenshots have different actual extents')
        absolute = np.abs(current - baseline)
        changed = np.any(absolute != 0, axis=2)
        result[name] = {'reference': reference, 'pixels': int(changed.size),
                        'changedPixels': int(changed.sum()), 'changedPercent': float(changed.mean() * 100),
                        'meanAbsoluteRGB8': float(absolute.mean()), 'p95AbsoluteRGB8': float(np.percentile(absolute, 95))}
    grades = {item['name']: item for item in payload['gradePairs']}
    first, second = pixels(grades['grade-original']), pixels(grades['grade-night'])
    if first.shape != second.shape:
        raise RuntimeError('strict grade pair screenshot extents differ')
    changed = np.any(first != second, axis=2)
    result['frozen-hdr-night-vs-original'] = {'pixels': int(changed.size),
        'changedPixels': int(changed.sum()), 'changedPercent': float(changed.mean() * 100),
        'meanAbsoluteRGB8': float(np.abs(first-second).mean()),
        'boundary': 'Pixel difference quantifies changed output only; it is not an art-quality acceptance metric.'}
    return result


def run_effect_captures(cdp, out, args, report, skip_journey=False):
    journey = []
    for index in range(0 if skip_journey else args.effect_room):
        checkpoint = cdp.evaluate(f'nativeCampaign.room({index})')
        journey.append(checkpoint)
        write_json(out / f'effects-journey-{index:02d}.json', checkpoint)
        report['captures'].append(capture(cdp, out, f'effects-journey-{index:02d}-{checkpoint["key"]}'))
        cdp.evaluate('nativeCampaign.next()')
    cdp.evaluate("nativeCampaign.tap('Enter');nativeCampaign.render('ordinary effect room')")
    report['effectJourney'] = journey
    source = (ROOT / 'tools/native_effect_capture.js').read_text(encoding='utf-8')
    (out / 'injected-effect-capture.js').write_text(source, encoding='utf-8')
    cdp.evaluate(source)
    cdp.evaluate('globalThis.nativeEffectCapture=new SteelMothNativeEffectCapture.NativeEffectCapture(nativeCampaign); true')
    captures = {}
    result = None
    primary_error = None
    try:
        report['effectIdentity'] = cdp.evaluate('nativeEffectCapture.initialize()')
        write_json(out / 'effects-frozen-ordinary-scene.json', cdp.evaluate('nativeEffectCapture.frozenScene'))
        for mode in ('Original', 'Night'):
            item = cdp.evaluate('nativeEffectCapture.grade(' + json.dumps(mode) + ')')
            shot = capture(cdp, out, 'effects-' + item['name'])
            captures[item['name']] = shot
            report['captures'].append(shot)
            write_json(out / ('effects-' + item['name'] + '.json'), {**item, 'capture': shot})
        for name in cdp.evaluate('SteelMothNativeEffectCapture.cases.map(item=>item.name)'):
            item = cdp.evaluate('nativeEffectCapture.fullCase(' + json.dumps(name) + ')')
            shot = capture(cdp, out, 'effects-' + name)
            captures[name] = shot
            report['captures'].append(shot)
            write_json(out / ('effects-' + name + '.json'), {**item, 'capture': shot})
            print('NATIVE_EFFECT_CAPTURE_CASE_JSON ' + json.dumps({
                'name': name, 'options': item['options'], 'completedFrames': item['completedFrames'],
                'sceneSha256': item['sceneSha256'], 'pngSha256': shot['sha256']}), flush=True)
    except Exception as error:
        primary_error = error
        raise
    finally:
        try:
            result = cdp.evaluate('nativeEffectCapture.close()')
        except Exception as cleanup_error:
            report['effectCaptureCleanupError'] = str(cleanup_error)
            if primary_error is None:
                raise
        else:
            for item in result.get('cases', []) + result.get('gradePairs', []):
                item['capture'] = captures.get(item['name'])
            report['effectCapture'] = result
            write_json(out / 'effects-comparison.json', result)
    failures = validate_effect_capture(result)
    if failures:
        raise RuntimeError('; '.join(failures))
    result['pixelDifferences'] = effect_image_differences(result, out)
    write_json(out / 'effects-comparison.json', result)


def main():
    from diagnose_sm505_presentation import ObserverCDP
    from validate_webgpu_ssgi_browser import browser_path, stop_browser, wait_for_page
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True, help='New directory; original evidence is never overwritten')
    parser.add_argument('--root', type=Path, default=ROOT)
    parser.add_argument('--external-origin', help='Existing standalone evaluator http://127.0.0.1:<port>; requires extracted EVALUATOR_SOURCE.json and verifies all served runtime bytes')
    parser.add_argument('--browser', help='Installed Chrome/Chromium/Edge executable')
    parser.add_argument('--backend', choices=('webgpu', 'webgl2', 'auto'), default='webgpu')
    parser.add_argument('--adapter', choices=('software', 'default'), default='software')
    parser.add_argument('--software-profile', choices=tuple(SOFTWARE_PROFILES), default=None, help='Software profile; defaults to the pixel-qualified swiftshader-vulkan profile. baseline preserves the original failing environment for diagnosis')
    parser.add_argument('--mode', choices=('presentation', 'campaign', 'effects', 'motion', 'grade'), default='campaign')
    parser.add_argument('--native-effect-profile', choices=('default', 'all'), default='default', help='Explicit normal-game effect URL controls; all allocates all effects for room, resize, backend and device-loss qualification')
    parser.add_argument('--effect-room', type=int, default=1, help='Authored room index reached through real campaign controls for --mode effects')
    parser.add_argument('--diagnostic-stages', action='store_true', help='Read-only scalar heartbeat and CDP phase journal; diagnostic observer only, not a performance run')
    parser.add_argument('--stage-probe', action='store_true', help='Diagnostic producer completion fences; serializes stages and is invalid for performance claims')
    parser.add_argument('--width', type=int, default=960)
    parser.add_argument('--height', type=int, default=540)
    parser.add_argument('--timeout', type=int, default=1800)
    parser.add_argument('--render-every-steps', type=int, default=120)
    args = parser.parse_args()
    if args.software_profile is None:
        args.software_profile = 'swiftshader-vulkan' if args.adapter == 'software' else 'baseline'
    if not 320 <= args.width <= 3840 or not 180 <= args.height <= 2160 or not 30 <= args.timeout <= 3600 or not 1 <= args.render_every_steps <= 600:
        parser.error('extent 320..3840 by 180..2160, timeout 30..3600, render interval 1..600 required')
    if args.adapter != 'software' and args.software_profile != 'baseline':
        parser.error('--software-profile requires --adapter software')
    if not 0 <= args.effect_room <= 8:
        parser.error('--effect-room must be between 0 and 8')
    if args.native_effect_profile == 'all' and args.backend != 'webgpu':
        parser.error('--native-effect-profile all requires --backend webgpu')
    if args.mode in ('effects', 'motion', 'grade') and args.backend != 'webgpu':
        parser.error('--mode effects/motion requires --backend webgpu')
    root, out = args.root.resolve(), args.out.resolve()
    if out.exists():
        parser.error('--out must be new; preserve original attempts')
    out.mkdir(parents=True)
    expected_backend = 'webgl2' if args.backend == 'auto' else args.backend
    report = {'schema': 'steelmoth-native-gameplay-browser/v1', 'ok': False,
              'startedAt': dt.datetime.now(dt.timezone.utc).isoformat(),
              'configuration': {'requestedBackend': args.backend, 'expectedPresentation': expected_backend,
                                'adapterRequest': args.adapter, 'softwareProfile': args.software_profile if args.adapter == 'software' else None,
                                'width': args.width, 'height': args.height,
                                'dpr': 1, 'mode': args.mode, 'seed': 1397572098,
                                'stageCompletionProbe': args.stage_probe,
                                'observerStageDiagnostics': args.diagnostic_stages,
                                'nativeEffectProfile': args.native_effect_profile,
                                'effectRoom': args.effect_room if args.mode in ('effects', 'motion', 'grade') else None},
              'host': {'platform': platform.platform(), 'processor': platform.processor()},
              'captures': [], 'physicalAcceptance': False, 'performanceAcceptance': False,
              'boundary': 'Actual ordinary-game browser screenshots and authored campaign regression. Default-adapter execution is not automatically physical-target qualification. Software durations are not GPU-performance acceptance.'}
    cdp = proc = server = None
    stop_stage_diagnostics = None
    extra_observers = (('native_stage_completion_probe.js',) if args.stage_probe else ()) + (('native_effect_capture.js',) if args.mode in ('effects', 'motion', 'grade') else ()) + (('native_motion_capture.js', 'native_motion_gallery.py') if args.mode == 'motion' else ()) + (('native_grade_audit.js','native_grade_capture.py') if args.mode == 'grade' else ()) + (('native_evaluator_origin.py',) if args.external_origin else ())
    started = time.monotonic()
    try:
        report['source'] = source_identity(root, extra_observers)
        executable = browser_path(args.browser)
        if not executable:
            raise RuntimeError('Installed Chrome/Chromium/Edge executable unavailable')
        report['browserExecutable'] = executable
        if args.external_origin:
            from native_evaluator_origin import verify_origin
            report['externalEvaluatorOrigin'] = verify_origin(root, args.external_origin, report['source'])
            origin = report['externalEvaluatorOrigin']['origin']
        else:
            server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(QuietHandler, directory=str(root)))
            threading.Thread(target=server.serve_forever, daemon=True).start()
            origin = f'http://127.0.0.1:{server.server_address[1]}'
        query_options = {'rendererBackend': args.backend, 'webgpuQuality': 'Medium'}
        if args.native_effect_profile == 'all':
            query_options.update({NATIVE_EFFECT_QUERY[key]: ('1' if value else '0') if isinstance(value, bool) else value
                                  for key, value in NATIVE_EFFECT_ALL.items()})
        report['configuration']['gameQuery'] = query_options
        query = urllib.parse.urlencode(query_options)
        url = f'{origin}/index.html?{query}'
        with tempfile.TemporaryDirectory(prefix='steelmoth-native-campaign-', ignore_cleanup_errors=True) as profile:
            command = [executable, '--headless=new', '--no-first-run', '--no-default-browser-check',
                       '--disable-background-networking', '--disable-component-update', '--disable-sync',
                       '--enable-unsafe-webgpu', '--force-device-scale-factor=1', '--disable-dev-shm-usage',
                       f'--window-size={args.width},{args.height}', '--remote-debugging-port=0',
                       '--remote-allow-origins=*', f'--user-data-dir={profile}']
            if args.adapter == 'software':
                command += ['--no-sandbox', '--enable-unsafe-swiftshader', *SOFTWARE_PROFILES[args.software_profile]]
            command.append('about:blank')
            report['browserCommand'] = [v if not v.startswith('--user-data-dir=') else '--user-data-dir=<fresh-isolated-profile>' for v in command]
            deadline = time.monotonic() + args.timeout
            with (out / 'browser.log').open('wb') as log:
                proc = subprocess.Popen(command, cwd=root, stdout=log, stderr=log,
                                        start_new_session=os.name != 'nt',
                                        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0) if os.name == 'nt' else 0)
                try:
                    target = wait_for_page(proc, Path(profile), deadline)
                    cdp = ObserverCDP(target['webSocketDebuggerUrl'], timeout=240, deadline=deadline)
                    if args.diagnostic_stages:
                        stop_stage_diagnostics = start_stage_diagnostics(cdp, target['webSocketDebuggerUrl'], out, ObserverCDP)
                    for method in ('Runtime.enable', 'Page.enable', 'Log.enable'):
                        cdp.call(method)
                    report['browser'] = cdp.call('Browser.getVersion')
                    cdp.call('Emulation.setDeviceMetricsOverride', {'width': args.width, 'height': args.height, 'deviceScaleFactor': 1, 'mobile': False})
                    cdp.call('Page.addScriptToEvaluateOnNewDocument', {'source': PRELOAD})
                    (out / 'preload.js').write_text(PRELOAD, encoding='utf-8')
                    if args.stage_probe:
                        stage_observer = (ROOT / 'tools/native_stage_completion_probe.js').read_text(encoding='utf-8')
                        (out / 'injected-stage-probe.js').write_text(stage_observer, encoding='utf-8')
                        cdp.call('Page.addScriptToEvaluateOnNewDocument', {'source': stage_observer})
                    cdp.call('Page.navigate', {'url': url})
                    wait(cdp, "document.body?.dataset.ready==='1' && !!globalThis.steelMothBackendRuntime && !!game?.renderSceneBridge", min(deadline, time.monotonic() + 180), 'ordinary game startup')
                    wait(cdp, f"steelMothBackendRuntime.presentationBackend==={json.dumps(expected_backend)} && steelMothBackendRuntime.status==='ready'", min(deadline, time.monotonic() + 180), 'requested normal-game presentation', fail_on_fallback=expected_backend == 'webgpu')
                    controller = (ROOT / 'tools/native_gameplay_campaign.js').read_text(encoding='utf-8')
                    (out / 'injected-campaign.js').write_text(controller, encoding='utf-8')
                    cdp.evaluate(controller)
                    options = {'backend': expected_backend, 'renderEverySteps': args.render_every_steps}
                    cdp.evaluate('globalThis.nativeCampaign=new NativeGameplayCampaign(' + json.dumps(options) + '); nativeCampaign.start()')
                    report['initial'] = cdp.evaluate('nativeCampaign.snapshot()')
                    if expected_backend == 'webgpu':
                        report['nativeEffectLifecycle'] = [native_effect_checkpoint(cdp, args.native_effect_profile, 'ordinary startup')]
                    if args.stage_probe:
                        report['stageProbe'] = cdp.evaluate('globalThis.__smNativeStageProbe||null')
                    report['adapter'] = cdp.evaluate("(()=>{const r=steelMothBackendRuntime,g=game.renderer.gl,e=g.getExtension('WEBGL_debug_renderer_info');return {webgpu:r.diagnostics().webgpu?.adapterInfo||null,isFallbackAdapter:r.manager?.adapter?.isFallbackAdapter??r.manager?.adapter?.info?.isFallbackAdapter??null,webgl2:e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):null}})()")
                    report['captures'].append(capture(cdp, out, '00-ordinary-startup-' + expected_backend))
                    report['controlsAndMovement'] = cdp.evaluate('nativeCampaign.modalAndInputChecks()')
                    report['captures'].append(capture(cdp, out, '00-controls-and-movement-' + expected_backend))
                    report['graphicsControls'] = cdp.evaluate('nativeCampaign.openGraphicsControls()')
                    report['captures'].append(capture(cdp, out, '00-independent-graphics-controls'))
                    cdp.evaluate('nativeCampaign.closeGraphicsControls()')
                    if args.mode == 'effects':
                        run_effect_captures(cdp, out, args, report)
                    if args.mode == 'motion':
                        from native_motion_gallery import run_motion_captures
                        run_motion_captures(cdp, out, args, report, root, capture, write_json)
                    if args.mode == 'grade':
                        from native_grade_capture import run_grade_capture
                        run_grade_capture(cdp, out, args, report, root, capture, write_json)
                    if args.mode == 'campaign':
                        for room_index in range(9):
                            checkpoint = cdp.evaluate(f'nativeCampaign.room({room_index})')
                            write_json(out / f'room-{room_index:02d}.json', checkpoint)
                            report['captures'].append(capture(cdp, out, f'{room_index + 1:02d}-{checkpoint["key"]}'))
                            # Preserve growing evidence before the next room.
                            report['campaignPartial'] = cdp.evaluate('nativeCampaign.report')
                            write_json(out / 'report.json', report)
                            if room_index < 8:
                                cdp.evaluate('nativeCampaign.next()')
                        report['editor'] = cdp.evaluate('nativeCampaign.editorRoundTrip()')
                        report['captures'].append(capture(cdp, out, '10-editor-restored'))
                        report['campaign'] = cdp.evaluate('nativeCampaign.finish()')
                        report.pop('campaignPartial', None)
                        failures = validate_campaign(report['campaign'], expected_backend)
                        if failures:
                            raise RuntimeError('; '.join(failures))
                    if expected_backend == 'webgpu':
                        report['nativeEffectLifecycle'].append(native_effect_checkpoint(cdp, args.native_effect_profile, 'before backend retirement'))
                        report['switchToWebGL2'] = cdp.evaluate("nativeCampaign.switchBackend('webgl2')")
                        report['captures'].append(capture(cdp, out, '11-explicit-webgl2-fallback'))
                        report['switchToWebGPU'] = cdp.evaluate("nativeCampaign.switchBackend('webgpu')")
                        report['nativeEffectLifecycle'].append(native_effect_checkpoint(cdp, args.native_effect_profile, 'backend reselected'))
                        report['captures'].append(capture(cdp, out, '12-restored-webgpu'))
                        original_extent = [args.width, args.height]
                        reduced_extent = [max(320, args.width // 2), max(180, args.height // 2)]
                        for extent, label in ((reduced_extent, 'resize-small'), (original_extent, 'resize-restored')):
                            cdp.call('Emulation.setDeviceMetricsOverride', {'width': extent[0], 'height': extent[1], 'deviceScaleFactor': 1, 'mobile': False})
                            result = cdp.evaluate('nativeCampaign.render(' + json.dumps(label) + ')')
                            if result['canvas'] != extent:
                                raise RuntimeError('Resize did not reach exact native canvas extent: ' + str(result['canvas']))
                            report[label] = result
                            report['nativeEffectLifecycle'].append(native_effect_checkpoint(cdp, args.native_effect_profile, label))
                        report['deviceLoss'] = cdp.evaluate('nativeCampaign.deviceLoss()')
                        report['resourceRetirementChecks'] = cdp.evaluate("nativeCampaign.report.checks.filter(item=>item.name.includes('native effect resources'))")
                        report['captures'].append(capture(cdp, out, '13-actual-device-loss-fallback'))
                    # This reload exercises the real save/load/bootstrap, not a
                    # synthetic StoryState instance or a direct state assignment.
                    if args.mode == 'campaign':
                        cdp.call('Page.reload', {'ignoreCache': True})
                        wait(cdp, "document.body?.dataset.ready==='1' && !!globalThis.game && !!globalThis.steelMothBackendRuntime && game.state.completed.size===27", deadline, 'fresh bootstrap loading completed campaign')
                        report['reloadedProgress'] = cdp.evaluate("({room:game.room.index,completed:[...game.state.completed],collectibles:[...game.state.moths],companions:[...game.state.robots],released:[...game.state.released],errors:game.frameErrorCount})")
                        p = report['reloadedProgress']
                        if p['room'] != 8 or len(p['completed']) != 27 or len(p['collectibles']) != 9 or 'mote' not in p['released'] or p['errors']:
                            raise RuntimeError('Completed campaign failed fresh-bootstrap persistence')
                    report['javascriptExceptions'] = cdp.exceptions
                    if cdp.exceptions:
                        raise RuntimeError('Unexpected browser JavaScript exception')
                    report['ok'] = True
                except Exception:
                    if cdp:
                        try:
                            cdp.deadline = None; cdp.timeout = 10
                            report['failureState'] = cdp.evaluate("({ready:document.body?.dataset.ready||null,runtime:globalThis.steelMothBackendRuntime?.diagnostics?.()||null,game:globalThis.game?.diagnostics?.()||null,campaign:globalThis.nativeCampaign?.report||null,errors:globalThis.__smNativeCampaignErrors||[],stageProbe:globalThis.__smNativeStageProbe||null})")
                            report['captures'].append(capture(cdp, out, 'failure-preserved'))
                        except Exception as capture_error:
                            report['failureCaptureError'] = str(capture_error)
                    raise
                finally:
                    if stop_stage_diagnostics:
                        stop_stage_diagnostics(); stop_stage_diagnostics = None
                    if cdp:
                        report['javascriptExceptions'] = cdp.exceptions
                        report['browserEvents'] = cdp.events[-128:]
                        cdp.deadline = None; cdp.timeout = 5
                    stop_browser(proc, cdp)
                    report['browserExitCode'] = proc.poll()
                    proc = cdp = None
    except Exception as error:
        report['error'] = str(error)
        report['ok'] = False
    finally:
        if stop_stage_diagnostics:
            stop_stage_diagnostics()
        if proc:
            stop_browser(proc, cdp)
        if server:
            server.shutdown(); server.server_close()
        try:
            report['sourceAfter'] = source_identity(root, extra_observers)
            report['sourceUnchanged'] = source_equal(report['source'], report['sourceAfter'])
            if not report['sourceUnchanged']:
                report['ok'] = False; report['sourceError'] = 'Source changed during campaign'
        except Exception as error:
            report['ok'] = False; report['sourceError'] = str(error)
        report['durationSeconds'] = time.monotonic() - started
        report['finishedAt'] = dt.datetime.now(dt.timezone.utc).isoformat()
        write_json(out / 'report.json', report)
        files = sorted(p for p in out.rglob('*') if p.is_file() and p.name != 'SHA256SUMS.txt')
        (out / 'SHA256SUMS.txt').write_text(''.join(f'{sha(p)}  {p.relative_to(out).as_posix()}\n' for p in files), encoding='utf-8')
    print('NATIVE GAMEPLAY', 'PASS' if report['ok'] else 'FAIL', args.backend, args.mode, str(out))
    if not report['ok']:
        failure = report.get('failureState') or {}
        runtime = failure.get('runtime') or {}
        game_state = failure.get('game') or {}
        campaign = failure.get('campaign') or {}
        summary = {
            'error': str(report.get('error', report.get('sourceError', 'unspecified failure')))[:4000],
            'configuration': report['configuration'], 'adapter': report.get('adapter'),
            'runtime': {key: runtime.get(key) for key in ('requestedBackend', 'activeBackend',
                        'presentationBackend', 'status', 'fallbackReason', 'lastError', 'failureSnapshotCount')},
            'failureErrors': {key: (runtime.get(key) or {}).get('error') for key in ('firstFailure', 'lastFailure')},
            'game': {key: game_state.get(key) for key in ('room', 'position', 'frameErrorCount', 'lastFrameError')},
            'completedRooms': [item.get('key') for item in campaign.get('rooms') or []],
            'objectiveEvents': len(campaign.get('objectives') or []),
            'recentChecks': [{'name': item.get('name'), 'ok': item.get('ok'),
                              'evidence': json.dumps({k: v for k, v in item.items() if k not in ('name', 'ok')})[:1000]}
                             for item in (campaign.get('checks') or [])[-16:]],
            'javascriptErrors': (failure.get('errors') or [])[-8:],
            'failureCaptureError': report.get('failureCaptureError'), 'stageProbe': failure.get('stageProbe')}
        log_path = out / 'browser.log'
        if log_path.is_file():
            with log_path.open('rb') as stream:
                stream.seek(max(0, log_path.stat().st_size - 6000))
                summary['browserLogTail'] = stream.read().decode('utf-8', errors='replace')
        print('NATIVE_GAMEPLAY_FAILURE_JSON ' + json.dumps(summary, allow_nan=False))
    else:
        print('NATIVE_GAMEPLAY_SUMMARY_JSON ' + json.dumps({
            'sourceCommit': (report.get('source') or {}).get('commit'),
            'adapter': report.get('adapter'), 'configuration': report['configuration'],
            'rooms': len((report.get('campaign') or {}).get('rooms') or []),
            'objectives': len((report.get('campaign') or {}).get('objectives') or []),
            'captures': len(report['captures']), 'effectCases': len((report.get('effectCapture') or {}).get('cases') or []), 'sourceUnchanged': report.get('sourceUnchanged'),
            'deviceLossFallback': (report.get('deviceLoss') or {}).get('runtime', {}).get('presentationBackend')}))
    return 0 if report['ok'] else 1


if __name__ == '__main__':
    raise SystemExit(main())

