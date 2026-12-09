#!/usr/bin/env python3
"""Negative controls for authored-campaign evidence, without opening a browser."""
from __future__ import annotations

import copy
import json
import hashlib
import subprocess
import tempfile
from pathlib import Path
import unittest
from unittest import mock

import run_native_gameplay_campaign as runner
from run_native_gameplay_campaign import source_equal, validate_campaign, wait

ROOT = Path(__file__).resolve().parents[1]


class EvidenceTests(unittest.TestCase):
    def valid(self):
        story = json.loads((ROOT / 'game_data/story.json').read_text(encoding='utf-8'))
        runtime = {'presentationBackend': 'webgpu', 'autoWebGPUEnabled': False}
        return {'schema': 'steelmoth-native-gameplay-campaign/v1', 'ok': True,
                'authoredRooms': [{'key': r['key'], 'objectives': [o['object_id'] for o in r['objects']]} for r in story['rooms']],
                'rooms': [{'index': r['index'], 'key': r['key'], 'snapshot': {'runtime': dict(runtime)}} for r in story['rooms']],
                'objectives': [{'id': o['object_id']} for r in story['rooms'] for o in r['objects']],
                'transitions': [{'from': i, 'to': i + 1} for i in range(8)],
                'collectibles': [{'id': 'fragment_' + r['key']} for r in story['rooms']],
                'checks': [{'name': 'negative-control-fixture-' + str(i), 'ok': True} for i in range(75)],
                'initial': {'runtime': dict(runtime)}, 'physicalAcceptance': False,
                'visualAcceptance': False, 'performanceAcceptance': False}

    def test_complete_semantic_report(self):
        self.assertEqual(validate_campaign(self.valid(), 'webgpu'), [])

    def test_one_screenshot_cannot_replace_campaign(self):
        value = self.valid(); value['rooms'] = value['rooms'][:1]
        self.assertTrue(validate_campaign(value, 'webgpu'))

    def test_missing_duplicate_or_reordered_objectives_fail(self):
        for kind in ('missing', 'duplicate', 'reordered'):
            value = self.valid()
            if kind == 'missing': value['objectives'].pop()
            elif kind == 'duplicate': value['objectives'][-1] = value['objectives'][0]
            else: value['objectives'][0], value['objectives'][1] = value['objectives'][1], value['objectives'][0]
            with self.subTest(kind=kind): self.assertTrue(validate_campaign(value, 'webgpu'))

    def test_silent_fallback_and_auto_promotion_fail(self):
        for key, replacement in (('presentationBackend', 'webgl2'), ('autoWebGPUEnabled', True)):
            value = self.valid(); value['rooms'][4]['snapshot']['runtime'][key] = replacement
            with self.subTest(key=key): self.assertTrue(validate_campaign(value, 'webgpu'))

    def test_campaign_cannot_assert_hardware_or_visual_acceptance(self):
        for key in ('physicalAcceptance', 'visualAcceptance', 'performanceAcceptance'):
            value = self.valid(); value[key] = True
            with self.subTest(key=key): self.assertTrue(validate_campaign(value, 'webgpu'))

    def test_failed_assertion_or_skipped_door_fails(self):
        value = self.valid(); value['checks'][-1]['ok'] = False
        self.assertTrue(validate_campaign(value, 'webgpu'))
        value = self.valid(); value['transitions'][3]['to'] = 5
        self.assertTrue(validate_campaign(value, 'webgpu'))

    def test_source_drift_cannot_hide_behind_same_commit(self):
        before = {'commit': 'abc', 'tree': 'def', 'runtimeFileSha256': {'engine/game.js': '0123'}, 'observerSha256': {'probe': '4567'}}
        self.assertTrue(source_equal(before, copy.deepcopy(before)))
        for key in ('runtimeFileSha256', 'observerSha256'):
            after = copy.deepcopy(before); after[key][next(iter(after[key]))] = 'different'
            with self.subTest(key=key): self.assertFalse(source_equal(before, after))

    def test_stage_deadline_bounds_each_protocol_evaluation_and_restores(self):
        class FakeCDP:
            def __init__(self, deadline, result):
                self.deadline, self.result, self.observed = deadline, result, []
            def evaluate(self, expression):
                self.observed.append(self.deadline)
                if isinstance(self.result, Exception):
                    raise self.result
                return self.result
        for outer, stage, effective in ((500, 180, 180), (100, 180, 100), (None, 180, 180)):
            for outcome in (True, TimeoutError('protocol exceeded stage bound')):
                with self.subTest(outer=outer, outcome=type(outcome).__name__):
                    cdp = FakeCDP(outer, outcome)
                    with mock.patch('run_native_gameplay_campaign.time.monotonic', return_value=0):
                        if isinstance(outcome, Exception):
                            with self.assertRaises(TimeoutError):
                                wait(cdp, 'ordinary ready', stage, 'startup')
                        else:
                            self.assertTrue(wait(cdp, 'ordinary ready', stage, 'startup'))
                    self.assertEqual(cdp.observed, [effective])
                    self.assertEqual(cdp.deadline, outer)


    def test_all_effect_lifecycle_rejects_unallocated_or_wrong_selection(self):
        good = {'settings': dict(runner.NATIVE_EFFECT_ALL),
                'allocated': dict.fromkeys(('gtao', 'temporal', 'ssgi', 'atmosphere'), True)}
        cdp = mock.Mock()
        cdp.evaluate.return_value = good
        self.assertEqual(runner.native_effect_checkpoint(cdp, 'all', 'startup')['settings'], good['settings'])
        for key in good['allocated']:
            bad = copy.deepcopy(good); bad['allocated'][key] = False
            cdp.evaluate.return_value = bad
            with self.subTest(producer=key), self.assertRaisesRegex(RuntimeError, 'not active'):
                runner.native_effect_checkpoint(cdp, 'all', 'startup')
        bad = copy.deepcopy(good); bad['settings']['atmosphere'] = 'Off'
        cdp.evaluate.return_value = bad
        with self.assertRaisesRegex(RuntimeError, 'not active'):
            runner.native_effect_checkpoint(cdp, 'all', 'startup')

    def test_effect_cleanup_retains_primary_error_and_bounded_constructor(self):
        class CaptureCDP:
            def __init__(self, fail_initialize, fail_close):
                self.fail_initialize, self.fail_close = fail_initialize, fail_close
                self.expressions = []
            def evaluate(self, expression):
                self.expressions.append(expression)
                if expression == 'nativeEffectCapture.initialize()':
                    if self.fail_initialize:
                        raise RuntimeError('original GPU initialization failure')
                    return {}
                if expression == 'nativeEffectCapture.close()':
                    if self.fail_close:
                        raise RuntimeError('secondary cleanup failure')
                    return {'cases': [], 'gradePairs': [], 'ok': False}
                return None
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory(prefix='steelmoth-effect-cleanup-test-') as temp:
            root = Path(temp); (root / 'tools').mkdir()
            (root / 'tools/native_effect_capture.js').write_text('/* observer fixture */')
            for fail_close in (False, True):
                with self.subTest(cleanup_failure=fail_close):
                    cdp, report = CaptureCDP(True, fail_close), {'captures': []}
                    with mock.patch.object(runner, 'ROOT', root):
                        with self.assertRaisesRegex(RuntimeError, '^original GPU initialization failure$'):
                            runner.run_effect_captures(cdp, root, SimpleNamespace(effect_room=0), report)
                    constructors = [expression for expression in cdp.expressions if 'new SteelMothNativeEffectCapture' in expression]
                    self.assertEqual(len(constructors), 1)
                    self.assertTrue(constructors[0].endswith('; true'))
                    self.assertEqual(cdp.expressions[-1], 'nativeEffectCapture.close()')
                    if fail_close:
                        self.assertEqual(report['effectCaptureCleanupError'], 'secondary cleanup failure')
                    else:
                        self.assertEqual(report['effectCapture']['ok'], False)

    def test_external_snapshot_verifies_both_git_and_sha_bytes(self):
        with tempfile.TemporaryDirectory(prefix='steelmoth-identity-test-') as temp:
            base = Path(temp); root = base / 'runtime'; root.mkdir()
            names = ('index.html', 'style.css', 'webapp.js', 'sw.js', 'manifest.webmanifest',
                     'DEPLOYMENT_MANIFEST.json', 'game_manifest.json', 'WEBAPP_VERSION.txt', 'engine/game.js')
            manifest = {'schema': 'steelmoth-runtime-snapshot/v1', 'repository': 'techrote/steelmoth',
                        'commit': 'a' * 40, 'tree': 'b' * 40, 'files': {}}
            for name in names:
                payload = ('source bytes for ' + name + '\n').encode()
                path = root / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_bytes(payload)
                manifest['files'][name] = {'sha256': hashlib.sha256(payload).hexdigest(),
                    'gitBlobSha1': hashlib.sha1(b'blob ' + str(len(payload)).encode() + b'\0' + payload).hexdigest()}
            (base / 'tools').mkdir()
            for name in ('native_gameplay_campaign.js', 'run_native_gameplay_campaign.py'):
                (base / 'tools' / name).write_text('observer fixture')
            identity = root / 'NATIVE_SOURCE_IDENTITY.json'
            identity.write_text(json.dumps(manifest))
            with mock.patch.object(runner, 'ROOT', base), \
                 mock.patch.object(runner.subprocess, 'run', side_effect=subprocess.CalledProcessError(1, ['git'])):
                result = runner.source_identity(root)
                self.assertEqual(result['commit'], manifest['commit'])
                self.assertEqual(result['sourceProvenance']['kind'], 'externally-verified-runtime-snapshot')
                for field in ('sha256', 'gitBlobSha1'):
                    bad = copy.deepcopy(manifest); bad['files']['engine/game.js'][field] = '0' * len(bad['files']['engine/game.js'][field])
                    identity.write_text(json.dumps(bad))
                    with self.subTest(field=field), self.assertRaisesRegex(ValueError, 'identity mismatch'):
                        runner.source_identity(root)
                identity.write_text(json.dumps(manifest))
                (root / 'engine/game.js').write_text('changed runtime')
                with self.assertRaisesRegex(ValueError, 'identity mismatch'):
                    runner.source_identity(root)


if __name__ == '__main__':
    unittest.main()
