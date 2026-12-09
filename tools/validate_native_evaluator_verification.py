#!/usr/bin/env python3
"""Adversarial independent evaluator/source and loopback-origin checks."""
from __future__ import annotations
import copy
import hashlib
import http.server
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
import zipfile
from unittest import mock
import verify_native_evaluator as verifier
from native_evaluator_origin import loopback_origin, verify_origin


def sha(data): return hashlib.sha256(data).hexdigest()


class IndependentArchiveTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='native-portable-audit-tests-'); self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name); self.source = self.root / 'source'; self.source.mkdir()
        source_names = verifier.SOURCE_ENTRIES | {'engine/game.js', 'game_data/rooms.json', 'assets/generated/atlas.json', 'icons/icon.png'}
        for name in source_names:
            path = self.source / name; path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(('independent source fixture: ' + name).encode())
        self.git('init', '-q'); self.git('add', '.')
        self.git('-c', 'user.name=Source Audit Test', '-c', 'user.email=audit@example.invalid', 'commit', '-q', '-m', 'independent source fixture')
        self.commit = self.git('rev-parse', 'HEAD'); self.tree = self.git('rev-parse', 'HEAD^{tree}')
        self.members = {name: (self.source / name).read_bytes() for name in source_names}
        source = {name: sha(content) for name, content in self.members.items()}
        blobs = {name: hashlib.sha1(b'blob ' + str(len(content)).encode() + b'\0' + content).hexdigest() for name, content in self.members.items()}
        self.members['steelmoth-evaluator.exe'] = b'MZ TEST FIXTURE - NEVER EXECUTED'
        self.manifest = {'schema': 'steelmoth-native-evaluator/v1',
            'source': {'commit': self.commit, 'tree': self.tree, 'fileSha256': source,
                       'gitBlobSha1': blobs},
            'files': {k: sha(v) for k, v in self.members.items()},
            'launcher': {'executable': 'steelmoth-evaluator.exe', 'target': 'windows-amd64', 'sha256': sha(self.members['steelmoth-evaluator.exe'])},
            'disposition': {'draft': True, 'hold': True, 'autoWebGPUPromoted': False, 'physicalGPUAccepted': False, 'ownerAccepted': False}}

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.source), *args], text=True).strip()

    def archive(self, mutate=None, extra=None):
        members = dict(self.members); manifest = copy.deepcopy(self.manifest)
        if mutate: mutate(members, manifest)
        members['EVALUATOR_SOURCE.json'] = json.dumps(manifest).encode()
        members['SHA256SUMS.txt'] = ''.join(sha(data) + '  ' + name + '\n' for name, data in sorted(members.items())).encode()
        path = self.root / 'test.zip'
        with zipfile.ZipFile(path, 'w') as z:
            for name, data in members.items(): z.writestr(verifier.PREFIX + name, data)
            if extra: z.writestr(extra[0], extra[1])
        return path

    def verify(self, path): return verifier.inspect_archive(path, self.source, self.commit)

    def test_archive_agrees_with_exact_independent_git_blobs(self):
        _, _, manifest, result = self.verify(self.archive())
        self.assertEqual(result['verifiedGitBlobFiles'], len(verifier.SOURCE_ENTRIES) + 4); self.assertEqual(result['sourceTree'], self.tree)
        self.assertEqual(result['independentGitSourcePopulation'], result['verifiedGitBlobFiles'])
        self.assertEqual(manifest['source']['commit'], self.commit)

    def test_correctly_rehashed_forged_source_still_fails_git_comparison(self):
        def forge(files, m):
            content = b'forged ordinary entry'; files['index.html'] = content
            m['files']['index.html'] = m['source']['fileSha256']['index.html'] = sha(content)
            m['source']['gitBlobSha1']['index.html'] = hashlib.sha1(b'blob ' + str(len(content)).encode() + b'\0' + content).hexdigest()
        with self.assertRaisesRegex(ValueError, 'independently read Git blob'): self.verify(self.archive(forge))

    def test_forged_tree_and_acceptance_fail(self):
        for mutation in (lambda f, m: m['source'].update(tree='a' * 40), lambda f, m: m['disposition'].update(ownerAccepted=True)):
            with self.subTest(mutation=mutation), self.assertRaises(ValueError): self.verify(self.archive(mutation))

    def test_source_hash_mutation_fails(self):
        with self.assertRaisesRegex(ValueError, 'content hash'): self.verify(self.archive(lambda files, m: files.update({'index.html': b'changed'})))

    def test_extra_and_escape_members_fail_before_extraction(self):
        for name in (verifier.PREFIX + 'extra.js', verifier.PREFIX + '../escape', verifier.PREFIX + 'AUX.txt', verifier.PREFIX + 'COM¹', '/absolute', 'foreign/path'):
            with self.subTest(name=name), self.assertRaises(ValueError): self.verify(self.archive(extra=(name, b'bad')))

    def test_source_map_population_cannot_omit_claimed_blob(self):
        with self.assertRaisesRegex(ValueError, 'source identity maps'): self.verify(self.archive(lambda f, m: m['source']['gitBlobSha1'].clear()))

    def test_consistent_archive_cannot_omit_tracked_runtime_source(self):
        def omit(files, m):
            name = 'engine/game.js'; del files[name]; del m['files'][name]
            del m['source']['fileSha256'][name]; del m['source']['gitBlobSha1'][name]
        with self.assertRaisesRegex(ValueError, 'independent Git tree'): self.verify(self.archive(omit))

    def test_unknown_launcher_target_fails(self):
        with self.assertRaisesRegex(ValueError, 'unknown launcher target'):
            self.verify(self.archive(lambda files, m: m['launcher'].update(target='invented-amd64')))

    def test_wrong_launcher_signature_fails(self):
        def change(files, m):
            files['steelmoth-evaluator.exe'] = b'not windows'; m['files']['steelmoth-evaluator.exe'] = m['launcher']['sha256'] = sha(files['steelmoth-evaluator.exe'])
        with self.assertRaisesRegex(ValueError, 'PE executable'): self.verify(self.archive(change))

    def test_loopback_origin_parser_rejects_other_destinations(self):
        self.assertEqual(loopback_origin('http://127.0.0.1:8768/'), 'http://127.0.0.1:8768')
        for value in ('https://127.0.0.1:1', 'http://localhost:1', 'http://example.invalid:1', 'http://127.0.0.1', 'http://user@127.0.0.1:1', 'http://127.0.0.1:1/path', 'http://127.0.0.1:1/?x=1'):
            with self.subTest(value=value), self.assertRaises(ValueError): loopback_origin(value)

    def test_actual_loopback_bytes_match_and_tampering_fails(self):
        root = self.source; m = self.manifest; source = {'commit': self.commit, 'tree': self.tree, 'runtimeFileSha256': m['source']['fileSha256']}
        (root / 'EVALUATOR_SOURCE.json').write_text(json.dumps(m))
        state = {'tamper': False, 'redirect': False}
        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                if state['redirect']:
                    self.send_response(302); self.send_header('Location', 'http://example.invalid/'); self.end_headers(); return
                payload = b'tampered' if state['tamper'] else (root / self.path.lstrip('/')).read_bytes()
                self.send_response(200); self.send_header('Content-Length', str(len(payload))); self.end_headers(); self.wfile.write(payload)
            def log_message(self, *args): pass
        server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        try:
            origin = 'http://127.0.0.1:' + str(server.server_address[1]); result = verify_origin(root, origin, source)
            self.assertEqual(len(result['verifiedFiles']), len(m['source']['fileSha256']) + 1)
            state['tamper'] = True
            with self.assertRaisesRegex(ValueError, 'different bytes'): verify_origin(root, origin, source)
            state['tamper'] = False; state['redirect'] = True
            with self.assertRaisesRegex(ValueError, 'must not redirect'): verify_origin(root, origin, source)
        finally: server.shutdown(); server.server_close(); thread.join(timeout=1)


if __name__ == '__main__': unittest.main()
