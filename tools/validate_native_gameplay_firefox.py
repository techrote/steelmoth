#!/usr/bin/env python3
"""Negative controls for Firefox observer/capability claims; no browser simulation."""
from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
from pathlib import Path
import tempfile
import unittest
from unittest import mock

from run_native_gameplay_firefox import capability_status, firefox_preferences, observer_payload, FirefoxSession, PAGE_EVALUATE_SCRIPT


class FirefoxEvidenceTests(unittest.TestCase):
    def test_observer_preserves_original_source_and_has_no_fixture(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            original = b'<!doctype html><html><head><title>ordinary</title></head><body><script src="engine/game.js"></script></body></html>'
            (root / 'index.html').write_bytes(original)
            value = observer_payload(root)
            self.assertEqual((root / 'index.html').read_bytes(), original)
            self.assertEqual(value['identity']['originalIndexSha256'], hashlib.sha256(original).hexdigest())
            self.assertEqual(value['identity']['servedIndexSha256'], hashlib.sha256(value['index']).hexdigest())
            self.assertEqual(value['identity']['preloadSha256'], hashlib.sha256(value['preload']).hexdigest())
            self.assertIn(b'engine/game.js', value['index'])
            self.assertLess(value['index'].index(b'preload.js'), value['index'].index(b'engine/game.js'))
            for forbidden in (b'render_fixture_adapter', b'render_harness', b'renderTest=', b'game.x=', b'game.y='):
                self.assertNotIn(forbidden, value['preload'] + value['index'])

    def test_missing_index_insertion_point_fails(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'index.html').write_text('<body>not the ordinary entry</body>')
            with self.assertRaisesRegex(ValueError, 'head insertion'):
                observer_payload(root)

    def test_stock_preferences_do_not_promote_native_capability(self):
        self.assertNotIn('dom.webgpu.enabled', firefox_preferences())
        self.assertNotIn('webgl.force-enabled', firefox_preferences())
        self.assertTrue(firefox_preferences(True)['dom.webgpu.enabled'])
        self.assertEqual(firefox_preferences()['layout.css.devPixelsPerPx'], '1.0')

    def test_fallback_cannot_be_native_presentation(self):
        runtime = {'activeBackend': 'webgl2', 'presentationBackend': 'webgl2'}
        self.assertEqual(capability_status(False, runtime)['status'], 'unavailable')
        self.assertEqual(capability_status(True, runtime)['status'], 'failed')
        runtime['activeBackend'] = 'webgpu'
        self.assertEqual(capability_status(True, runtime)['status'], 'failed')
        runtime['presentationBackend'] = 'webgpu'
        self.assertEqual(capability_status(True, runtime)['status'], 'presented')

    def test_missing_adapter_is_unavailable_but_shader_error_is_failure(self):
        for message in ('WebGPU unavailable: requestAdapter returned null (preferred and fallback)',
                        'No WebGPU adapter', 'adapter is unavailable'):
            with self.subTest(message=message):
                runtime = {'activeBackend': 'webgl2', 'presentationBackend': 'webgl2', 'fallbackReason': message}
                self.assertEqual(capability_status(True, runtime)['status'], 'unavailable')
        runtime = {'activeBackend': 'webgl2', 'presentationBackend': 'webgl2',
                   'lastError': {'message': 'WGSL pipeline validation failed'}}
        self.assertEqual(capability_status(True, runtime)['status'], 'failed')


    def test_context_override_is_independent_and_explicit(self):
        stock = firefox_preferences()
        diagnostic = firefox_preferences(webgl_force_enabled=True)
        self.assertEqual(set(diagnostic) - set(stock), {'webgl.force-enabled'})
        self.assertTrue(diagnostic['webgl.force-enabled'])
        self.assertNotIn('dom.webgpu.enabled', diagnostic)
        self.assertEqual({key: value for key, value in diagnostic.items() if key != 'webgl.force-enabled'}, stock)

    def test_firefox_stage_deadline_also_bounds_webdriver_calls(self):
        class FakeSession(FirefoxSession):
            def __init__(self, deadline, result):
                super().__init__(None, None, deadline)
                self.result, self.observed = result, []
            def evaluate(self, expression):
                self.observed.append(self.deadline)
                if isinstance(self.result, Exception):
                    raise self.result
                return self.result
        for outer, effective in ((500, 180), (100, 100)):
            for outcome in (True, TimeoutError('bounded webdriver call')):
                with self.subTest(outer=outer, outcome=type(outcome).__name__):
                    session = FakeSession(outer, outcome)
                    with mock.patch('run_native_gameplay_firefox.time.monotonic', return_value=0):
                        if isinstance(outcome, Exception):
                            with self.assertRaises(TimeoutError):
                                session.wait('ordinary ready', 'startup', seconds=180)
                        else:
                            self.assertTrue(session.wait('ordinary ready', 'startup', seconds=180))
                    self.assertEqual(session.observed, [effective])
                    self.assertEqual(session.deadline, outer)


    @unittest.skipUnless(shutil.which('node'), 'Node required for independent JavaScript realm regression')
    def test_observer_persists_in_page_across_fresh_driver_realms(self):
        # Actual JavaScript contexts reproduce the lost-global failure. This is a
        # bridge regression check, not a simulated browser/campaign acceptance.
        script = r"""
const vm=require('node:vm'),fs=require('node:fs');
const {bridge,controller}=JSON.parse(fs.readFileSync(0,'utf8'));
async function scenario(code){
  const page=vm.createContext({});
  vm.runInContext('globalThis.window=globalThis',page);
  const pageWindow=vm.runInContext('globalThis',page);
  function execute(source){
    return new Promise((resolve,reject)=>{
      const freshDriver=vm.createContext({window:pageWindow,arguments:[source,resolve]});
      try{vm.runInContext(code,freshDriver);}catch(error){reject(error);}
    });
  }
  const first=await execute(controller+';globalThis.nativeCampaign={steps:3};true');
  const second=await execute('({controller:typeof NativeGameplayCampaign,steps:++nativeCampaign.steps,pageIdentity:globalThis===window})');
  const third=await execute('Promise.resolve(nativeCampaign.steps)');
  const rejected=await execute('Promise.reject(new TypeError("realm rejection"))');
  const thrown=await execute('(()=>{throw new RangeError("realm throw")})()');
  return{first,second,third,rejected,thrown};
}
(async()=>{
  const fixed=await scenario(bridge);
  if(!fixed.first.ok||!fixed.second.ok||fixed.second.value.controller!=='function'||fixed.second.value.steps!==4||!fixed.second.value.pageIdentity||!fixed.third.ok||fixed.third.value!==4)throw new Error('page observer did not persist');
  if(fixed.rejected.ok||!fixed.rejected.error.includes('TypeError: realm rejection')||!fixed.rejected.stack||fixed.thrown.ok||!fixed.thrown.error.includes('RangeError: realm throw')||!fixed.thrown.stack)throw new Error('page exceptions were not preserved');
  const broken=await scenario(bridge.replace('window.eval(source)','eval(source)'));
  if(broken.second.ok||broken.third.ok)throw new Error('negative direct-eval control failed to detect disposable globals');
  process.stdout.write(JSON.stringify({pageRealmPersists:true,disposableRealmRejected:true,promisesAndExceptionsPreserved:true}));
})().catch(error=>{console.error(error);process.exitCode=1;});
"""
        controller = Path(__file__).with_name('native_gameplay_campaign.js').read_text(encoding='utf-8')
        result = subprocess.run(['node', '-e', script],
                                input=json.dumps({'bridge': PAGE_EVALUATE_SCRIPT, 'controller': controller}),
                                text=True, capture_output=True, timeout=15)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {
            'pageRealmPersists': True, 'disposableRealmRejected': True,
            'promisesAndExceptionsPreserved': True})


if __name__ == '__main__':
    unittest.main()
