#!/usr/bin/env python3
"""Adversarial source identity gate for historical matched renderer replay."""
from pathlib import Path
from unittest.mock import patch
import hashlib
from native_motion_gallery import BASELINE, MODULES, prepare_reference

ROOT=Path(__file__).resolve().parents[1]
bundle=prepare_reference(ROOT)
assert bundle['commit']==BASELINE
assert bundle['tree']=='f463d8f7641166b88cae8b08be10b2379ad53e1d'
assert len(bundle['modules'])==len(MODULES)==5
assert len(bundle['unchangedDependencies'])>=40
for module in bundle['modules']:
    assert hashlib.sha256(module['source'].encode()).hexdigest()==module['sha256']
original=Path.read_bytes
for suffix in ('engine/webgpu_forward_lighting.js','engine/pseudo_depth.js','engine/webgpu_scene_effects.js'):
    def changed(self, _suffix=suffix):
        content=original(self)
        return content+b'\n// intentional independent negative witness\n' if self.as_posix().endswith(_suffix) else content
    try:
        with patch.object(Path,'read_bytes',changed):
            prepare_reference(ROOT)
    except ValueError as error:
        assert suffix in str(error)
    else:
        raise AssertionError('Changed shared renderer dependency was accepted: '+suffix)
print('NATIVE MOTION REFERENCE PASS: exact baseline identity, five historical modules, common dependency hashes, and three rejected shared-source mutations')
