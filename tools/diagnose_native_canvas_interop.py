#!/usr/bin/env python3
"""Diagnose native WebGPU canvas and retained WebGL2 compositor interoperability.

This deliberately small two-canvas page is an environment diagnostic, never a
substitute for the ordinary-game presentation or campaign admission gate.
"""
from __future__ import annotations

import argparse
import base64
import functools
import hashlib
import http.server
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import time

from PIL import Image
from diagnose_sm505_presentation import ObserverCDP
from validate_webgpu_ssgi_browser import browser_path, stop_browser, wait_for_page

HTML = r"""<!doctype html><meta charset="utf-8">
<style>html,body{margin:0}body{display:flex}canvas{width:64px;height:64px}</style>
<canvas id="legacy" width="64" height="64"></canvas><canvas id="native" width="64" height="64"></canvas>
<script>
globalThis.evidence={phase:'startup',errors:[],loss:null};
globalThis.runNativeInterop=async()=>{
const e=evidence,gl=document.getElementById('legacy').getContext('webgl2',{preserveDrawingBuffer:true});
if(!gl)throw Error('no retained WebGL2 context');
const ext=gl.getExtension('WEBGL_debug_renderer_info');
e.webgl=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown';
gl.clearColor(1,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);gl.finish();e.phase='request-adapter';
const adapter=await navigator.gpu.requestAdapter();if(!adapter)throw Error('no WebGPU adapter');
e.adapter={vendor:adapter.info?.vendor,architecture:adapter.info?.architecture,description:adapter.info?.description,isFallbackAdapter:adapter.info?.isFallbackAdapter??adapter.isFallbackAdapter??null};
const device=await adapter.requestDevice();globalThis.interopDevice=device;
device.lost.then(info=>{e.loss={reason:info.reason,message:info.message}});
device.addEventListener('uncapturederror',event=>e.errors.push(event.error.message));
const context=document.getElementById('native').getContext('webgpu');
e.phase='configure';e.format=navigator.gpu.getPreferredCanvasFormat();
context.configure({device,format:e.format,alphaMode:'opaque'});
e.phase='get-current-texture';const texture=context.getCurrentTexture();
e.phase='encode';const encoder=device.createCommandEncoder({label:'native-interop-clear'});
const pass=encoder.beginRenderPass({colorAttachments:[{view:texture.createView(),loadOp:'clear',storeOp:'store',clearValue:{r:0,g:1,b:0,a:1}}]});
pass.end();device.queue.submit([encoder.finish()]);e.phase='submitted';
await device.queue.onSubmittedWorkDone();e.phase='completed';
await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
e.phase='compositor-frame';return e;
};
</script>
"""

# Chromium documents the Vulkan compositing flags in
# https://developer.chrome.com/blog/supercharge-web-ai-testing
# and uses --use-webgpu-adapter=swiftshader in its own FlagSpecificConfig:
# https://chromium.googlesource.com/chromium/src/+/refs/heads/main/third_party/blink/web_tests/FlagSpecificConfig
VARIANTS = {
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


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--browser')
    parser.add_argument('--variant', choices=tuple(VARIANTS) + ('all',), default='all')
    parser.add_argument('--timeout', type=int, default=45)
    args = parser.parse_args()
    if not 10 <= args.timeout <= 120:
        parser.error('--timeout must be between 10 and 120 seconds per variant')
    out = args.out.resolve()
    if out.exists():
        parser.error('--out must be new; retain previous failed environment attempts')
    out.mkdir(parents=True)
    (out / 'interop.html').write_text(HTML, encoding='utf-8')
    executable = browser_path(args.browser)
    if not executable:
        parser.error('installed Chrome/Chromium executable unavailable')
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(out)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    names = tuple(VARIANTS) if args.variant == 'all' else (args.variant,)
    report = {'schema': 'steelmoth-native-canvas-interop/v1', 'variants': [],
              'boundary': 'Synthetic two-canvas compositor diagnosis only; no game, campaign, visual or physical-performance acceptance.',
              'sourceSha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
              'pageSha256': hashlib.sha256(HTML.encode()).hexdigest()}
    try:
        for name in names:
            directory = out / name
            directory.mkdir()
            item = {'variant': name, 'ok': False}
            cdp = proc = None
            started = time.monotonic()
            with tempfile.TemporaryDirectory(prefix='steelmoth-interop-', ignore_cleanup_errors=True) as profile:
                command = [executable, '--headless=new', '--no-sandbox', '--no-first-run',
                           '--no-default-browser-check', '--disable-background-networking',
                           '--disable-component-update', '--disable-sync',
                           '--enable-unsafe-webgpu', '--enable-unsafe-swiftshader',
                           '--disable-dev-shm-usage', '--force-device-scale-factor=1',
                           '--remote-debugging-port=0', '--remote-allow-origins=*',
                           '--user-data-dir=' + profile, *VARIANTS[name], 'about:blank']
                item['command'] = [x if not x.startswith('--user-data-dir=') else '--user-data-dir=<isolated>' for x in command]
                deadline = time.monotonic() + args.timeout
                with (directory / 'browser.log').open('wb') as log:
                    try:
                        proc = subprocess.Popen(command, stdout=log, stderr=log, start_new_session=os.name != 'nt',
                                                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0) if os.name == 'nt' else 0)
                        target = wait_for_page(proc, Path(profile), deadline)
                        cdp = ObserverCDP(target['webSocketDebuggerUrl'], timeout=args.timeout, deadline=deadline)
                        cdp.call('Runtime.enable'); cdp.call('Page.enable'); cdp.call('Log.enable')
                        item['browser'] = cdp.call('Browser.getVersion')
                        cdp.call('Emulation.setDeviceMetricsOverride', {'width': 128, 'height': 64, 'deviceScaleFactor': 1, 'mobile': False})
                        cdp.call('Page.navigate', {'url': 'http://127.0.0.1:' + str(server.server_address[1]) + '/interop.html'})
                        while not cdp.evaluate("typeof runNativeInterop==='function'"):
                            if time.monotonic() > deadline:
                                raise TimeoutError('interop document startup')
                            time.sleep(.05)
                        item['result'] = cdp.evaluate('runNativeInterop()')
                        raw = base64.b64decode(cdp.call('Page.captureScreenshot', {'format': 'png', 'fromSurface': True})['data'], validate=True)
                        capture = directory / 'native-and-retained-webgl2.png'
                        capture.write_bytes(raw)
                        image = Image.open(capture).convert('RGB')
                        item['capture'] = {'file': str(capture.relative_to(out)), 'sha256': hashlib.sha256(raw).hexdigest(),
                                           'size': list(image.size), 'pixels': [list(image.getpixel((32, 32))), list(image.getpixel((96, 32)))]}
                        item['final'] = cdp.evaluate('evidence')
                        item['ok'] = item['capture']['pixels'] == [[255, 0, 0], [0, 255, 0]] and not item['final']['loss'] and not item['final']['errors']
                        if not item['ok']:
                            item['error'] = 'native/retained canvas compositor pixels or device state failed'
                    except Exception as error:
                        item['error'] = str(error)
                        if cdp:
                            try:
                                cdp.deadline = None; cdp.timeout = 3
                                item['failureState'] = cdp.evaluate('globalThis.evidence||null')
                            except Exception as nested:
                                item['failureStateError'] = str(nested)
                    finally:
                        if cdp:
                            item['events'] = cdp.events[-32:]
                            cdp.deadline = None; cdp.timeout = 3
                        if proc:
                            stop_browser(proc, cdp)
                        item['durationSeconds'] = time.monotonic() - started
            item['browserLogTail'] = (directory / 'browser.log').read_text(errors='replace')[-15000:]
            report['variants'].append(item)
            (out / 'report.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
            print(json.dumps(item), flush=True)
    finally:
        server.shutdown(); server.server_close()
    report['anyWorkingVariant'] = any(item['ok'] for item in report['variants'])
    (out / 'report.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    return 0 if report['anyWorkingVariant'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
