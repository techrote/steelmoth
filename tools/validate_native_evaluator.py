#!/usr/bin/env python3
"""Adversarial portable-source packaging checks; no renderer acceptance claims.

Go compilation is stubbed only in packaging unit tests. The independent Go
tests and clean checkout build exercise the actual standalone executable.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest import mock
import zipfile

import build_native_evaluator as builder


class EvaluatorPackagingTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='steelmoth-evaluator-test-')
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.root = self.base / 'source'
        self.root.mkdir()
        for name in builder.DIRECTORIES:
            (self.root / name).mkdir(parents=True)
        for name in builder.FIXED_FILES:
            self.write(name, 'fixture\n')
        self.write('index.html', '<!doctype html><link rel="stylesheet" href="style.css?v=1"><script src="engine/game.js"></script><script src="webapp.js"></script>')
        self.write('style.css', 'body {color:white}')
        self.write('webapp.js', "import('./engine/backend_runtime.js?v=1');")
        self.write('engine/backend_runtime.js', "import './webgpu_device.js';")
        self.write('engine/webgpu_device.js', 'export const fixture = true;')
        self.write('engine/game.js', "loadJSON('game_data/maps.json'); loadJSON('assets/generated/atlas.json');")
        self.write('game_data/maps.json', '{"rooms":[]}')
        self.write('icons/icon.png', b'PNG fixture bytes; not gameplay imagery')
        self.write('game_manifest.json', json.dumps({'launch': 'index.html', 'data': {'maps': 'game_data/maps.json', 'atlas': 'assets/generated/atlas.json'}}))
        self.write('manifest.webmanifest', json.dumps({'start_url': './index.html', 'icons': [{'src': 'icons/icon.png'}]}))
        atlas = {}
        for index, key in enumerate(('image', 'bump_image', 'specular_image', 'material_normal_roughness_image', 'material_height_image')):
            atlas[key] = 'assets/generated/atlas-' + str(index) + '.png'
            self.write(atlas[key], b'Image fixture; packaging-only test')
        self.write('assets/generated/atlas.json', json.dumps(atlas))
        self.git('init', '-q')
        self.git('config', 'core.autocrlf', 'false')
        self.git('add', '.')
        self.git('-c', 'user.name=Evaluator Tests', '-c', 'user.email=evaluator@example.invalid',
                 'commit', '-q', '-m', 'source fixture')
        self.real_run = subprocess.run

    def write(self, name, data):
        full = self.root / name
        full.parent.mkdir(parents=True, exist_ok=True)
        full.write_bytes(data if isinstance(data, bytes) else data.encode('utf-8'))

    def git(self, *args):
        return subprocess.run(['git', '-C', str(self.root), *args], check=True,
                              capture_output=True, text=True).stdout.strip()

    def fake_go(self, command, **kwargs):
        if command[0] != '/packaging-test-only/go':
            return self.real_run(command, **kwargs)
        if command[1] == 'version':
            return subprocess.CompletedProcess(command, 0, 'go version go1.24.0 linux/amd64\n', '')
        self.assertEqual(command[1], 'build')
        stage = Path(kwargs['cwd'])
        self.assertNotEqual(stage, self.root)
        committed = self.real_run(['git', '-C', str(self.root), 'show', 'HEAD:tools/native_evaluator/main.go'],
                                  capture_output=True, check=True).stdout
        self.assertEqual((stage / 'tools/native_evaluator/main.go').read_bytes(), committed)
        self.assertEqual(kwargs['env']['CGO_ENABLED'], '0')
        self.assertEqual(kwargs['env']['GOTOOLCHAIN'], 'local')
        output = Path(command[command.index('-o') + 1])
        output.write_bytes(b'MZ PACKAGING TEST ONLY - not a runnable executable')
        return subprocess.CompletedProcess(command, 0, '', '')

    def build(self, name='candidate.zip', side_effect=None):
        with mock.patch.object(builder.shutil, 'which', return_value='/packaging-test-only/go'), \
             mock.patch.object(builder.subprocess, 'run', side_effect=side_effect or self.fake_go):
            return builder.build(self.root, self.base / name, 'windows-amd64')

    def test_entry_module_and_material_graph_is_complete(self):
        graph = builder.runtime_graph(builder.source_files(self.root))
        for name in ('engine/game.js', 'engine/backend_runtime.js', 'engine/webgpu_device.js',
                     'game_data/maps.json', 'assets/generated/atlas-4.png', 'icons/icon.png'):
            self.assertIn(name, graph['reachableFiles'])
        self.assertIn(['webapp.js', 'engine/backend_runtime.js'], graph['dependencyEdges'])

    def test_missing_import_and_atlas_image_fail_closed(self):
        for name in ('engine/webgpu_device.js', 'assets/generated/atlas-3.png'):
            with self.subTest(name=name):
                file = self.root / name
                original = file.read_bytes()
                file.unlink()
                with self.assertRaisesRegex(ValueError, 'missing runtime dependency'):
                    builder.runtime_graph(builder.source_files(self.root))
                file.write_bytes(original)

    def test_external_and_escape_runtime_references_fail_closed(self):
        for reference in ('https://example.invalid/engine.js', '../../outside.js', '/missing.js', '../%2e%2e/outside.js'):
            with self.subTest(reference=reference):
                self.write('webapp.js', 'import(' + json.dumps(reference) + ');')
                with self.assertRaises(ValueError):
                    builder.runtime_graph(builder.source_files(self.root))

    def test_ordinary_game_cannot_be_replaced_by_diagnostic_shell(self):
        self.write('index.html', '<script src="webapp.js"></script>')
        with self.assertRaisesRegex(ValueError, 'engine/game.js'):
            builder.runtime_graph(builder.source_files(self.root))

    def test_nonportable_names_rejected(self):
        for name in ('../escape', '/absolute', 'a\\b', 'a//b', 'a/./b', 'a/../b',
                     'a/file.', 'a/file ', 'a/NUL.txt', 'a/CON', 'a/COM1.log',
                     'a/COM¹.log', 'a/LPT²', 'a/AUX .txt', 'a/thing:stream',
                     'a/question?', 'a/\x00name', 'a/less<than'):
            with self.subTest(name=name), self.assertRaises(ValueError):
                builder.portable_name(name)

    def test_case_and_unicode_aliases_rejected(self):
        # Exact tracked identities must be tested without asking Windows or
        # normalization-insensitive filesystems to create impossible files.
        pairs = (('engine/Mixed/a.js', 'engine/mixed/b.js'),
                 ('engine/caf\u00e9.js', 'engine/cafe\u0301.js'))
        for first, second in pairs:
            with self.subTest(first=first):
                with self.assertRaisesRegex(ValueError, 'collision'):
                    builder.validate_portable_paths([first, second])
                tree = b''.join(b'100644 blob ' + b'a' * 40 + b'\t' +
                                name.encode('utf-8') + b'\0' for name in (first, second))
                result = subprocess.CompletedProcess([], 0, stdout=tree, stderr=b'')
                with mock.patch.object(builder.subprocess, 'run', return_value=result):
                    with self.assertRaisesRegex(ValueError, 'collision'):
                        builder.committed_sources(self.root, 'a' * 40,
                                                  {first: self.root / first, second: self.root / second})
                    # The same guard applies if a normalized checkout lost one
                    # exact identity before filesystem enumeration.
                    with self.assertRaisesRegex(ValueError, 'collision'):
                        builder.committed_sources(self.root, 'a' * 40, {first: self.root / first})

    def test_source_file_symlink_rejected_even_when_bytes_match(self):
        target = self.root / 'engine/webgpu_device.js'
        external = self.base / 'same-bytes.js'
        external.write_bytes(target.read_bytes())
        target.unlink()
        try:
            target.symlink_to(external)
        except OSError as error:
            self.skipTest('OS does not permit symlink creation: ' + str(error))
        with self.assertRaisesRegex(ValueError, 'independent regular file'):
            builder.source_files(self.root)

    def test_linked_directory_and_hardlink_rejected(self):
        outside = self.base / 'outside'
        outside.mkdir()
        (outside / 'foreign.js').write_text('foreign')
        link = self.root / 'engine/linked'
        try:
            link.symlink_to(outside, target_is_directory=True)
        except OSError as error:
            self.skipTest('OS does not permit directory symlinks: ' + str(error))
        with self.assertRaisesRegex(ValueError, 'linked runtime directory'):
            builder.source_files(self.root)
        link.unlink()
        os.link(self.root / 'engine/webgpu_device.js', self.root / 'engine/hardlink.js')
        with self.assertRaisesRegex(ValueError, 'independent regular file'):
            builder.source_files(self.root)

    def test_dirty_or_untracked_sources_cannot_claim_commit(self):
        self.write('engine/uncommitted.js', 'new runtime')
        with self.assertRaisesRegex(ValueError, 'must be committed'):
            self.build()
        (self.root / 'engine/uncommitted.js').unlink()
        self.write('engine/webgpu_device.js', 'changed tracked runtime')
        with self.assertRaisesRegex(ValueError, 'must be clean'):
            self.build()

    def test_verified_archive_is_deterministic_and_source_matched(self):
        first = self.build('first.zip')
        second = self.build('second.zip')
        self.assertEqual(first['archiveSha256'], second['archiveSha256'])
        with zipfile.ZipFile(first['archive']) as archive:
            self.assertIsNone(archive.testzip())
            prefix = 'steelmoth-native-evaluator/'
            manifest = json.loads(archive.read(prefix + 'EVALUATOR_SOURCE.json'))
            self.assertEqual(manifest['source']['commit'], self.git('rev-parse', 'HEAD'))
            self.assertEqual(manifest['source']['tree'], self.git('rev-parse', 'HEAD^{tree}'))
            self.assertFalse(manifest['disposition']['physicalGPUAccepted'])
            self.assertFalse(manifest['disposition']['autoWebGPUPromoted'])
            self.assertTrue(manifest['disposition']['hold'])
            for name, expected in manifest['files'].items():
                self.assertEqual(hashlib.sha256(archive.read(prefix + name)).hexdigest(), expected)
            expected = set(manifest['files']) | {'EVALUATOR_SOURCE.json', 'SHA256SUMS.txt'}
            self.assertEqual({name.removeprefix(prefix) for name in archive.namelist()}, expected)
            self.assertIn('engine/game.js', manifest['runtimeGraph']['reachableFiles'])

    def test_existing_output_and_output_race_preserve_original(self):
        output = self.base / 'existing.zip'
        output.write_bytes(b'previous evidence')
        with self.assertRaisesRegex(ValueError, 'new .zip'):
            self.build(output.name)
        self.assertEqual(output.read_bytes(), b'previous evidence')
        original_zip = builder.write_zip
        def publish_racer(stage, target, epoch):
            original_zip(stage, target, epoch)
            (self.base / 'raced.zip').write_bytes(b'other publisher')
        with mock.patch.object(builder, 'write_zip', side_effect=publish_racer):
            with self.assertRaisesRegex(ValueError, 'appeared during build'):
                self.build('raced.zip')
        self.assertEqual((self.base / 'raced.zip').read_bytes(), b'other publisher')
        original_link = os.link
        def link_racer(source, target, *args, **kwargs):
            Path(target).write_bytes(b'last instant publisher')
            return original_link(source, target, *args, **kwargs)
        with mock.patch.object(builder.os, 'link', side_effect=link_racer):
            with self.assertRaises(FileExistsError):
                self.build('last-race.zip')
        self.assertEqual((self.base / 'last-race.zip').read_bytes(), b'last instant publisher')

    def test_compile_failure_and_source_drift_publish_nothing(self):
        def compile_failure(command, **kwargs):
            if command[0] == '/packaging-test-only/go' and command[1] == 'build':
                raise subprocess.CalledProcessError(1, command, stderr='intentional packaging failure')
            return self.fake_go(command, **kwargs)
        with self.assertRaises(subprocess.CalledProcessError):
            self.build('failed.zip', compile_failure)
        self.assertFalse((self.base / 'failed.zip').exists())
        def source_drift(command, **kwargs):
            result = self.fake_go(command, **kwargs)
            if command[0] == '/packaging-test-only/go' and command[1] == 'build':
                self.write('engine/webgpu_device.js', 'source drift')
            return result
        with self.assertRaisesRegex(ValueError, 'source changed'):
            self.build('drifted.zip', source_drift)
        self.assertFalse((self.base / 'drifted.zip').exists())

    def test_archive_hash_mismatch_is_not_published(self):
        original_zip = builder.write_zip
        def altered_stage(stage, target, epoch):
            (stage / 'engine/game.js').write_text('changed after hashing')
            original_zip(stage, target, epoch)
        with mock.patch.object(builder, 'write_zip', side_effect=altered_stage):
            with self.assertRaisesRegex(ValueError, 'ZIP source mismatch'):
                self.build('corrupt.zip')
        self.assertFalse((self.base / 'corrupt.zip').exists())


    def test_clean_crlf_checkout_still_packages_exact_committed_bytes(self):
        self.git('config', 'core.autocrlf', 'true')
        name = 'tools/native_evaluator/main.go'
        source = self.root / name
        original = source.read_bytes()
        self.assertIn(b'\n', original)
        source.write_bytes(original.replace(b'\n', b'\r\n'))
        # Refresh the index after changing conversion settings. Git must
        # normalize the working copy back to exactly the existing HEAD blob.
        self.git('add', '--', name)
        self.assertEqual(self.git('rev-parse', ':' + name), self.git('rev-parse', 'HEAD:' + name))
        self.assertEqual(self.git('status', '--porcelain=v1', '--untracked-files=no'), '')
        report = self.build('crlf.zip')
        with zipfile.ZipFile(report['archive']) as archive:
            prefix = 'steelmoth-native-evaluator/'
            value = json.loads(archive.read(prefix + 'EVALUATOR_SOURCE.json'))
            self.assertEqual(archive.read(prefix + name), original)
            self.assertEqual(value['source']['fileSha256'][name], hashlib.sha256(original).hexdigest())
            self.assertNotEqual(value['source']['checkoutFileSha256'][name], value['source']['fileSha256'][name])
            self.assertEqual(value['source']['gitBlobSha1'][name], self.git('rev-parse', 'HEAD:' + name))

    def test_false_go_program_cannot_build_evaluator(self):
        def non_go(command, **kwargs):
            if command[0] == '/packaging-test-only/go':
                return subprocess.CompletedProcess(command, 0, 'different Go program\n', '')
            return self.real_run(command, **kwargs)
        with self.assertRaisesRegex(ValueError, 'standard Go toolchain'):
            self.build('wrong-tool.zip', non_go)


if __name__ == '__main__':
    unittest.main()
