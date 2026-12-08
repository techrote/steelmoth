#!/usr/bin/env python3
"""Negative controls for Firefox observer/capability claims; no browser simulation."""
from __future__ import annotations

import hashlib
from pathlib import Path
import tempfile
import unittest

from run_native_gameplay_firefox import capability_status, firefox_preferences, observer_payload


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


if __name__ == '__main__':
    unittest.main()
