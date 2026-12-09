#!/usr/bin/env python3
"""Build an exact-source portable evaluator with a standalone loopback host."""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
from html.parser import HTMLParser
import json
import os
import posixpath
import re
from pathlib import Path, PurePosixPath
import shutil
import stat
import subprocess
import tempfile
import unicodedata
import zipfile
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
DIRECTORIES = ('engine', 'game_data', 'assets/generated', 'icons')
FIXED_FILES = (
    'index.html', 'style.css', 'webapp.js', 'sw.js', 'manifest.webmanifest',
    'DEPLOYMENT_MANIFEST.json', 'WEBAPP_VERSION.txt', 'game_manifest.json',
    'evaluator.html', '000PLAY.bat', '000WEBGL2.bat', '000PLAY.sh', '000WEBGL2.sh',
    'docs/NATIVE_WEBGPU_EVALUATOR.md', 'tools/build_native_evaluator.py',
    'tools/validate_native_evaluator.py',
    'tools/native_evaluator/main.go', 'tools/native_evaluator/main_test.go',
)
TARGETS = {'windows-amd64': ('windows', 'amd64', 'steelmoth-evaluator.exe'),
           'linux-amd64': ('linux', 'amd64', 'steelmoth-evaluator'),
           'darwin-arm64': ('darwin', 'arm64', 'steelmoth-evaluator')}
RESERVED = {'CON', 'PRN', 'AUX', 'NUL', *(f'COM{i}' for i in range(1, 10)), *(f'LPT{i}' for i in range(1, 10)),
            *(f'{prefix}{digit}' for prefix in ('COM', 'LPT') for digit in '¹²³')}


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
        if part.split('.')[0].rstrip(' .').upper() in RESERVED:
            raise ValueError('reserved Windows package name: ' + repr(name))
    return unicodedata.normalize('NFC', name).casefold()


def validate_portable_paths(names):
    """Check exact path identities before any host filesystem normalization."""
    aliases = {}
    for name in names:
        portable_name(name)
        # Directory aliases can merge independently named trees on Windows.
        for count in range(1, len(PurePosixPath(name).parts) + 1):
            prefix = '/'.join(PurePosixPath(name).parts[:count])
            alias = portable_name(prefix)
            if alias in aliases and aliases[alias] != prefix:
                raise ValueError('portable path collision: ' + prefix + ' / ' + aliases[alias])
            aliases[alias] = prefix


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
    names = {}
    unique_paths = sorted(set(paths))
    validate_portable_paths(path.relative_to(root).as_posix() for path in unique_paths)
    for path in unique_paths:
        name = path.relative_to(root).as_posix()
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



class RuntimeReferences(HTMLParser):
    def __init__(self):
        super().__init__()
        self.references = []

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if values.get('src'):
            self.references.append(values['src'])
        if tag == 'link' and values.get('href'):
            self.references.append(values['href'])


def runtime_graph(paths):
    """Validate the current game's static entry/module and manifest asset graph.

    All engine/data/generated files are packaged, including dynamic consumers.
    This scan additionally fails early for a missing or external ordinary entry,
    import, literal asset load, CSS asset, PWA icon, or material atlas image.
    Browser campaign qualification remains the runtime execution check.
    """
    entries = ('index.html', 'webapp.js', 'game_manifest.json', 'manifest.webmanifest',
               'assets/generated/atlas.json')
    pending = list(entries)
    seen, edges = set(), set()

    def add(owner, reference, document_relative=False):
        if not isinstance(reference, str) or not reference:
            raise ValueError('invalid runtime reference from ' + owner)
        value = urlsplit(reference)
        if value.scheme == 'data':
            return
        if value.scheme or value.netloc:
            raise ValueError('external runtime dependency: ' + owner + ' -> ' + reference)
        if not value.path:
            return
        raw = unquote(value.path)
        base = '' if document_relative or raw.startswith('/') else posixpath.dirname(owner)
        name = posixpath.normpath(posixpath.join(base, raw.lstrip('/')))
        portable_name(name)
        if name not in paths:
            raise ValueError('missing runtime dependency: ' + owner + ' -> ' + name)
        edges.add((owner, name))
        if name not in seen:
            pending.append(name)

    while pending:
        name = pending.pop()
        if name in seen:
            continue
        if name not in paths:
            raise ValueError('missing ordinary runtime entry: ' + name)
        seen.add(name)
        suffix = PurePosixPath(name).suffix.lower()
        if suffix not in ('.html', '.js', '.mjs', '.css', '.json', '.webmanifest'):
            continue
        text = paths[name].read_text(encoding='utf-8')
        if suffix == '.html':
            parser = RuntimeReferences()
            parser.feed(text)
            for reference in parser.references:
                add(name, reference)
        elif suffix in ('.js', '.mjs'):
            patterns = (
                r'\bimport\s*\(\s*["\']([^"\']+)["\']',
                r'\b(?:import|export)\s+(?:[^;\n]*?\s+from\s*)?["\']([^"\']+)["\']',
                r'\bnew\s+URL\s*\(\s*["\']([^"\']+)["\']\s*,\s*import\.meta\.url',
            )
            for pattern in patterns:
                for reference in re.findall(pattern, text):
                    add(name, reference)
            for reference in re.findall(r'\b(?:loadJSON|loadImage)\s*\(\s*["\']([^"\']+)["\']', text):
                add(name, reference, document_relative=True)
        elif suffix == '.css':
            for reference in re.findall(r'url\s*\(\s*["\']?([^"\')\s]+)', text):
                add(name, reference)
            for reference in re.findall(r'@import\s+["\']([^"\']+)["\']', text):
                add(name, reference)
        elif name == 'game_manifest.json':
            value = json.loads(text)
            if value.get('launch') != 'index.html':
                raise ValueError('ordinary game manifest must launch index.html')
            add(name, value['launch'], document_relative=True)
            for reference in value['data'].values():
                add(name, reference, document_relative=True)
        elif suffix == '.webmanifest':
            value = json.loads(text)
            add(name, value['start_url'])
            for icon in value.get('icons', []):
                add(name, icon['src'])
        elif name == 'assets/generated/atlas.json':
            value = json.loads(text)
            for key in ('image', 'bump_image', 'specular_image',
                        'material_normal_roughness_image', 'material_height_image'):
                add(name, value[key], document_relative=True)
    if 'engine/game.js' not in seen:
        raise ValueError('ordinary engine/game.js is not reachable from index.html')
    return {'schema': 'steelmoth-native-runtime-graph/v1', 'entry': 'index.html',
            'reachableFiles': sorted(seen), 'dependencyEdges': [list(edge) for edge in sorted(edges)],
            'packagedFileCount': len(paths),
            'boundary': 'Static ordinary-game graph plus complete engine/data/generated directories; browser campaign execution qualifies dynamic behavior.'}



def committed_sources(root, commit, paths):
    """Resolve exact Git blobs, independently of platform checkout filters."""
    result = subprocess.run(['git', '-C', str(root), 'ls-tree', '-r', '-z', '--full-tree', commit],
                            check=True, capture_output=True, timeout=30)
    objects = {}
    selected_names = []
    for record in result.stdout.split(b'\0'):
        if not record:
            continue
        metadata, raw_name = record.split(b'\t', 1)
        mode, kind, object_id = metadata.split()
        name = raw_name.decode('utf-8')
        if name in FIXED_FILES or any(name.startswith(directory + '/') for directory in DIRECTORIES):
            selected_names.append(name)
        if name not in paths:
            continue
        if kind != b'blob' or mode not in (b'100644', b'100755'):
            raise ValueError('committed package source must be a regular Git blob: ' + name)
        objects[name] = object_id.decode('ascii')
    # A case-insensitive checkout can merge distinct tracked directory names.
    # Inspect the exact Git tree even if that checkout cannot represent them.
    validate_portable_paths(selected_names)
    if set(selected_names) != set(paths) or set(objects) != set(paths):
        raise ValueError('package source is missing from the exact committed tree')
    return objects


def committed_bytes(root, object_id):
    return subprocess.run(['git', '-C', str(root), 'cat-file', 'blob', object_id],
                          check=True, capture_output=True, timeout=30).stdout


def write_zip(stage, target, epoch):
    timestamp = dt.datetime.fromtimestamp(max(epoch, 315532800), dt.timezone.utc)
    date = (timestamp.year, timestamp.month, timestamp.day, timestamp.hour, timestamp.minute, timestamp.second)
    with zipfile.ZipFile(target, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for file in sorted(p for p in stage.rglob('*') if p.is_file()):
            name = file.relative_to(stage).as_posix()
            portable_name(name)
            info = zipfile.ZipInfo('steelmoth-native-evaluator/' + name, date_time=date)
            info.create_system = 3
            mode = 0o100755 if name.startswith('steelmoth-evaluator') or name in ('000PLAY.sh', '000WEBGL2.sh') else 0o100644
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
    checkout_hashes = {name: sha(path.read_bytes()) for name, path in paths.items()}
    objects = committed_sources(root, commit, paths)
    source_hashes = {}
    go = shutil.which('go')
    if not go:
        raise ValueError('Go toolchain is needed to build the standalone launcher; it is not needed to play')
    toolchain = subprocess.run([go, 'version'], capture_output=True, text=True, check=True, timeout=15).stdout.strip()
    if not re.fullmatch(r'go version go\d+\.\d+(?:\.\d+)?(?:[a-z]+\d*)? [\w/]+', toolchain):
        raise ValueError('the discovered go executable is not the standard Go toolchain: ' + toolchain)
    goos, goarch, executable = TARGETS[target]
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='steelmoth-evaluator-build-') as temp:
        stage = Path(temp) / 'stage'; stage.mkdir()
        for name, path in paths.items():
            destination = stage / name; destination.parent.mkdir(parents=True, exist_ok=True)
            payload = committed_bytes(root, objects[name])
            destination.write_bytes(payload)
            source_hashes[name] = sha(payload)
        graph = runtime_graph({name: stage / name for name in paths})
        env = {**os.environ, 'GOOS': goos, 'GOARCH': goarch, 'CGO_ENABLED': '0',
               'GOTOOLCHAIN': 'local', 'GOWORK': 'off', 'GO111MODULE': 'off'}
        command = [go, 'build', '-trimpath', '-buildvcs=false', '-ldflags=-s -w',
                   '-o', str(stage / executable), './tools/native_evaluator/main.go']
        if any(sha((stage / name).read_bytes()) != expected for name, expected in source_hashes.items()):
            raise ValueError('source changed while staging evaluator')
        # Compile the verified staged Go source, so the executable and included
        # launcher source remain identical even if the checkout changes later.
        subprocess.run(command, cwd=stage, env=env, check=True, timeout=600)
        if goos == 'windows' and (stage / executable).read_bytes()[:2] != b'MZ':
            raise ValueError('Windows executable was not produced')
        file_hashes = {name: sha((stage / name).read_bytes()) for name in paths}
        file_hashes[executable] = sha((stage / executable).read_bytes())
        metadata = {
            'schema': 'steelmoth-native-evaluator/v1',
            'source': {'commit': commit, 'tree': tree, 'commitTimestamp': epoch,
                       'fileSha256': source_hashes, 'gitBlobSha1': objects,
                       'checkoutFileSha256': checkout_hashes,
                       'byteSource': 'exact committed Git blobs; checkout line endings/filters do not alter package bytes'},
            'files': dict(sorted(file_hashes.items())), 'runtimeGraph': graph,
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
        current_paths = source_files(root)
        if commit != git(root, 'rev-parse', 'HEAD') or set(current_paths) != set(paths) or any(sha(path.read_bytes()) != checkout_hashes[name] for name, path in current_paths.items()):
            raise ValueError('source changed during evaluator build')
        descriptor, staged_archive = tempfile.mkstemp(prefix='.' + out.stem + '-', suffix='.tmp', dir=out.parent)
        os.close(descriptor); staged_archive = Path(staged_archive)
        try:
            write_zip(stage, staged_archive, epoch)
            if out.exists():
                raise ValueError('output appeared during build; refusing overwrite')
            # A same-filesystem hard link publishes the already verified bytes
            # atomically and fails if another process created the final path.
            os.link(staged_archive, out)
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
