#!/usr/bin/env python3
"""Run production environment WGSL against explicit canonical-input fixtures.

This isolated correctness probe cannot qualify ordinary-game presentation or
physical frame budgets. No capability-unavailable result is a pass.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import threading
import time
from validate_sm505_presentation_browser import CDP, Quiet, Server, free_port, json_get
from validate_webgpu_ssgi_browser import browser_path, stop_browser

ROOT = Path(__file__).resolve().parents[1]


def identity():
    page = ROOT / 'webgpu-environment-smoke.html'
    names = ['webgpu-environment-smoke.html', 'tools/run_native_environment_probe.py']
    names.extend(re.findall(r'<script src="([^"]+)"', page.read_text(encoding='utf-8')))
    result = {'sha256': {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in names}}
    for key, revision in [('commit', 'HEAD'), ('tree', 'HEAD^{tree}')]:
        value = subprocess.run(['git', 'rev-parse', revision], cwd=ROOT, capture_output=True, text=True, timeout=10)
        result[key] = value.stdout.strip() if value.returncode == 0 else None
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=Path('artifacts/native-environment'))
    parser.add_argument('--browser')
    parser.add_argument('--timeout', type=float, default=240)
    args = parser.parse_args()
    if not 10 <= args.timeout <= 900:
        parser.error('--timeout must be between 10 and 900 seconds')
    out = args.out.resolve(); out.mkdir(parents=True, exist_ok=True)
    report = {'schema': 'steelmoth-native-environment-probe/v1', 'ok': False,
              'physicalAcceptance': False, 'ordinaryGameplayAcceptance': False,
              'boundary': 'Actual production WGSL, GPU compute/composite/readback on a declared software adapter. Explicit fixtures; no ordinary-game or physical-performance acceptance.'}
    server = proc = cdp = None
    profile = None
    try:
        report['source'] = identity()
        executable = browser_path(args.browser)
        if not executable:
            raise RuntimeError('Installed Chrome/Chromium executable unavailable')
        server = Server(('127.0.0.1', 0), lambda *a, **kw: Quiet(*a, directory=str(ROOT), **kw))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        debug = free_port(); profile = tempfile.TemporaryDirectory(prefix='steelmoth-environment-', ignore_cleanup_errors=True)
        url = f'http://127.0.0.1:{server.server_address[1]}/webgpu-environment-smoke.html'
        command = [executable, '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--no-first-run',
                   '--disable-background-networking', '--disable-component-update', '--disable-sync',
                   '--use-angle=swiftshader', '--use-vulkan=swiftshader', '--enable-features=Vulkan',
                   '--enable-unsafe-swiftshader', '--enable-unsafe-webgpu', '--remote-allow-origins=*',
                   f'--remote-debugging-port={debug}', f'--user-data-dir={profile.name}', url]
        report['command'] = [item if not item.startswith('--user-data-dir=') else '--user-data-dir=<fresh-profile>' for item in command[:-1]] + ['<local-fixture-url>']
        deadline = time.monotonic() + args.timeout
        with (out / 'browser.log').open('wb') as log:
            proc = subprocess.Popen(command, cwd=ROOT, stdout=log, stderr=log, start_new_session=os.name != 'nt')
            target = None
            while time.monotonic() < deadline and proc.poll() is None:
                try:
                    target = next((row for row in json_get(f'http://127.0.0.1:{debug}/json/list') if 'webgpu-environment-smoke.html' in row.get('url', '')), None)
                    if target: break
                except Exception: pass
                time.sleep(.15)
            if not target:
                raise RuntimeError('Fixture browser target unavailable')
            cdp = CDP(target['webSocketDebuggerUrl'], timeout=30, deadline=deadline)
            cdp.call('Runtime.enable'); report['browser'] = cdp.call('Browser.getVersion')
            while time.monotonic() < deadline:
                if cdp.eval("document.body?.dataset.nativeEnvironmentDone==='1'"): break
                time.sleep(.2)
            else:
                raise TimeoutError('Native fixture exceeded its original workload deadline')
            result = cdp.eval('globalThis.nativeEnvironmentResult')
            report['probe'] = result
            if not isinstance(result, dict) or result.get('pass') is not True:
                raise RuntimeError(str((result or {}).get('error', 'Native fixture failed')))
            checks = result.get('checks') or []
            if len(checks) < 40 or not all(row.get('pass') is True for row in checks):
                raise RuntimeError('Incomplete or failed native environment assertion population')
            report['sourceAfter'] = identity()
            if report['sourceAfter'] != report['source']:
                raise RuntimeError('Probe source changed during execution')
            report['ok'] = True
    except Exception as error:
        report['error'] = str(error)
    finally:
        if cdp: cdp.close()
        if proc: stop_browser(proc, None)
        if server: server.shutdown(); server.server_close()
        if profile: profile.cleanup()
        (out / 'report.json').write_text(json.dumps(report, indent=2, sort_keys=True, allow_nan=False)+'\n', encoding='utf-8')
    print(json.dumps({'ok': report['ok'], 'checks': len((report.get('probe') or {}).get('checks') or []), 'error': report.get('error'), 'out': str(out)}))
    return 0 if report['ok'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
