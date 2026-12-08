#!/usr/bin/env python3
"""Negative controls for authored-campaign evidence, without opening a browser."""
from __future__ import annotations

import copy
import json
from pathlib import Path
import unittest

from run_native_gameplay_campaign import source_equal, validate_campaign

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


if __name__ == '__main__':
    unittest.main()
