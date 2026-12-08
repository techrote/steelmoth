#!/usr/bin/env python3
"""Build an exact-source portable evaluator with a standalone loopback host."""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import stat
import subprocess
import tempfile
import unicodedata
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DIRECTORIES = ('engine', 'game_data', 'assets/generated', 'icons')
FIXED_FILES = (
    'index.html', 'style.css', 'webapp.js', 'sw.js', 'manifest.webmanifest',
    'DEPLOYMENT_MANIFEST.json', 'WEBAPP_VERSION.txt', 'game_manifest.json',
    'evaluator.html', '000PLAY.bat', '000WEBGL2.bat',
    'docs/NATIVE_WEBGPU_EVALUATOR.md', 'tools/build_native_evaluator.py',
    'tools/native_evaluator/main.go', 'tools/native_evaluator/main_test.go',
)
TARGETS = {'windows-amd64': ('windows', 'amd64', 'steelmoth-evaluator.exe'),
           'linux-amd64': ('linux', 'amd64', 'steelmoth-evaluator'),
           'darwin-arm64': ('darwin', 'arm64', 'steelmoth-evaluator')}
RESERVED = {'CON', 'PRN', 'AUX', 'NUL', *(f'COM{i}' for i in range(1, 10)), *(f'LPT{i}' for i in range(1, 10))}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def git(root, *args):
    return subprocess.run(['git', '-C', str(root), *args], check=True, capture_output=True,
                          text=True, timeout=30).stdout.strip()


def portable_name(name):
    path = PurePosixPath(name)
    if not name or '\\' in name or path.is_absolute() or path.as_posix() != name:
        raise ValueError('noncanonical package path: ' + repr(name))
    for part in path.parts:
        if part in ('', '.', '..') or part.endswith((' ', '.')) or any(ord(c) < 32 or c in '<>:"|?*' for c in part):
            raise ValueError('nonportable package path: ' + repr(name))
        if part.split('.')[0].upper() in RESERVED:
            raise ValueError('reserved Windows package name: ' + repr(name))
    return unicodedata.normalize('NFC', name).casefold()


def source_files(root):
    paths = [root / name for name in FIXED_FILES]
    for name in DIRECTORIES:
        base = root / name
        if not base.is_dir() or base.is_symlink():
            raise ValueError('missing or linked runtime directory: ' + name)
        for directory, dirs, files in os.walk(base, followlinks=False):
            for child in dirs:
                if (Path(directory) / child).is_symlink():
                    raise ValueError('linked runtime directory: ' + str(Path(directory) / child))
            paths.extend(Path(directory) / child for child in files)
    names, aliases = {}, {}
    for path in sorted(set(paths)):
        name = path.relative_to(root).as_posix()
        alias = portable_name(name)
        if alias in aliases and aliases[alias] != name:
            raise ValueError('portable path collision: ' + name + ' / ' + aliases[alias])
        aliases[alias] = name
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError('source must be an independent regular file: ' + name)
        for parent in path.parents:
            if parent == root:
                break
            if parent.is_symlink():
                raise ValueError('source parent is linked: ' + name)
        names[name] = path
    return names


def write_zip(stage, target, epoch):
    timestamp = dt.datetime.fromtimestamp(max(epoch, 315532800), dt.timezone.utc)
    date = (timestamp.year, timestamp.month, timestamp.day, timestamp.hour, timestamp.minute, timestamp.second)
    with zipfile.ZipFile(target, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for file in sorted(p for p in stage.rglob('*') if p.is_file()):
            name = file.relative_to(stage).as_posix()
            portable_name(name)
            info = zipfile.ZipInfo('steelmoth-native-evaluator/' + name, date_time=date)
            info.create_system = 3
            mode = 0o100755 if name.startswith('steelmoth-evaluator') else 0o100644
            info.external_attr = mode << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, file.read_bytes(), compresslevel=9)
    with zipfile.ZipFile(target) as archive:
        bad = archive.testzip()
        if bad:
            raise ValueError('ZIP integrity failure: ' + bad)
        manifest = json.loads(archive.read('steelmoth-native-evaluator/EVALUATOR_SOURCE.json'))
        for name, expected in manifest['files'].items():
            if sha(archive.read('steelmoth-native-evaluator/' + name)) != expected:
                raise ValueError('ZIP source mismatch: ' + name)


def build(root, out, target):
    if target not in TARGETS:
        raise ValueError('unknown evaluator target')
    root = Path(root).resolve(); out = Path(out).resolve()
    if out.exists() or out.suffix.lower() != '.zip':
        raise ValueError('output must be a new .zip path; preserve prior candidates')
    paths = source_files(root)
    tracked = set(git(root, 'ls-files').splitlines())
    untracked = [name for name in paths if name not in tracked]
    if untracked:
        raise ValueError('all packaged sources must be committed: ' + ', '.join(untracked))
    if git(root, 'status', '--porcelain=v1', '--untracked-files=no'):
        raise ValueError('tracked source must be clean before building a source-matched evaluator')
    commit = git(root, 'rev-parse', 'HEAD')
    tree = git(root, 'rev-parse', 'HEAD^{tree}')
    epoch = int(git(root, 'show', '-s', '--format=%ct', 'HEAD'))
    source_hashes = {name: sha(path.read_bytes()) for name, path in paths.items()}
    go = shutil.which('go')
    if not go:
        raise ValueError('Go toolchain is needed to build the standalone launcher; it is not needed to play')
    toolchain = subprocess.run([go, 'version'], capture_output=True, text=True, check=True, timeout=15).stdout.strip()
    goos, goarch, executable = TARGETS[target]
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='steelmoth-evaluator-build-') as temp:
        stage = Path(temp) / 'stage'; stage.mkdir()
        for name, path in paths.items():
            destination = stage / name; destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(path.read_bytes())
        env = {**os.environ, 'GOOS': goos, 'GOARCH': goarch, 'CGO_ENABLED': '0',
               'GOTOOLCHAIN': 'local', 'GOWORK': 'off', 'GO111MODULE': 'off'}
        command = [go, 'build', '-trimpath', '-buildvcs=false', '-ldflags=-s -w',
                   '-o', str(stage / executable), './tools/native_evaluator/main.go']
        subprocess.run(command, cwd=root, env=env, check=True, timeout=600)
        if goos == 'windows' and (stage / executable).read_bytes()[:2] != b'MZ':
            raise ValueError('Windows executable was not produced')
        file_hashes = {name: sha((stage / name).read_bytes()) for name in paths}
        file_hashes[executable] = sha((stage / executable).read_bytes())
        metadata = {
            'schema': 'steelmoth-native-evaluator/v1',
            'source': {'commit': commit, 'tree': tree, 'commitTimestamp': epoch,
                       'fileSha256': source_hashes},
            'files': dict(sorted(file_hashes.items())),
            'launcher': {'target': target, 'executable': executable, 'sha256': file_hashes[executable],
                         'toolchain': toolchain, 'cgo': False,
                         'build': ['go', 'build', '-trimpath', '-buildvcs=false', '-ldflags=-s -w',
                                   '-o', executable, './tools/native_evaluator/main.go']},
            'disposition': {'draft': True, 'hold': True, 'autoWebGPUPromoted': False,
                            'physicalGPUAccepted': False, 'ownerAccepted': False},
        }
        (stage / 'EVALUATOR_SOURCE.json').write_text(json.dumps(metadata, indent=2, sort_keys=True) + '\n', encoding='utf-8')
        (stage / 'SHA256SUMS.txt').write_text(''.join(f'{digest}  {name}\n' for name, digest in sorted(file_hashes.items())) +
                                           f'{sha((stage / "EVALUATOR_SOURCE.json").read_bytes())}  EVALUATOR_SOURCE.json\n', encoding='utf-8')
        if commit != git(root, 'rev-parse', 'HEAD') or any(sha(path.read_bytes()) != source_hashes[name] for name, path in paths.items()):
            raise ValueError('source changed during evaluator build')
        descriptor, staged_archive = tempfile.mkstemp(prefix='.' + out.stem + '-', suffix='.tmp', dir=out.parent)
        os.close(descriptor); staged_archive = Path(staged_archive)
        try:
            write_zip(stage, staged_archive, epoch)
            if out.exists():
                raise ValueError('output appeared during build; refusing overwrite')
            os.replace(staged_archive, out)
        finally:
            staged_archive.unlink(missing_ok=True)
    return {'ok': True, 'archive': str(out), 'archiveSha256': sha(out.read_bytes()),
            'archiveBytes': out.stat().st_size, 'sourceCommit': commit, 'sourceTree': tree,
            'packagedFiles': len(file_hashes), 'target': target, 'launcherToolchain': toolchain,
            'physicalGPUAccepted': False, 'ownerAccepted': False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--target', choices=sorted(TARGETS), default='windows-amd64')
    args = parser.parse_args()
    try:
        report = build(args.root, args.out, args.target)
    except Exception as error:
        print(json.dumps({'ok': False, 'error': str(error)}))
        return 1
    print(json.dumps(report, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
