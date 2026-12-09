#!/usr/bin/env python3
"""Independently verify, extract and execute an exact-source portable evaluator.

Does not import the builder. Archives, identities and Git blobs are checked
before the standalone launcher executes. Optional campaigns use that launcher's
HTTP origin, including independent native and WebGL2 ordinary-game populations.
"""
from __future__ import annotations
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import queue
import re
import signal
import stat
import subprocess
import sys
import threading
import time
import unicodedata
import zipfile
from native_evaluator_origin import verify_origin

ROOT = Path(__file__).resolve().parents[1]
PREFIX = 'steelmoth-native-evaluator/'
# This is the portable distribution contract, resolved from the independent Git
# tree rather than the builder or the untrusted archive's own inventory.
SOURCE_ENTRIES = {
    'index.html', 'style.css', 'webapp.js', 'sw.js', 'manifest.webmanifest',
    'DEPLOYMENT_MANIFEST.json', 'WEBAPP_VERSION.txt', 'game_manifest.json',
    'evaluator.html', '000PLAY.bat', '000WEBGL2.bat', '000PLAY.sh', '000WEBGL2.sh',
    'docs/NATIVE_WEBGPU_EVALUATOR.md', 'tools/build_native_evaluator.py',
    'tools/validate_native_evaluator.py', 'tools/native_evaluator/main.go',
    'tools/native_evaluator/main_test.go',
}
SOURCE_TREES = ('engine/', 'game_data/', 'assets/generated/', 'icons/')
LAUNCHERS = {'windows-amd64': ('steelmoth-evaluator.exe', b'MZ', 'Windows PE'),
             'linux-amd64': ('steelmoth-evaluator', b'\x7fELF', 'Linux ELF'),
             'darwin-arm64': ('steelmoth-evaluator', b'\xcf\xfa\xed\xfe', 'Darwin Mach-O')}


def sha(data): return hashlib.sha256(data).hexdigest()


def require(condition, message):
    if not condition: raise ValueError(message)


def git(root, *args):
    return subprocess.run(['git', '-C', str(root), *args], check=True, capture_output=True, timeout=30).stdout


def safe_name(name):
    path = PurePosixPath(name)
    require(bool(name) and not path.is_absolute() and path.as_posix() == name and '\\' not in name and
            all(part not in ('', '.', '..') and not part.endswith((' ', '.')) and
                not any(ord(char) < 32 or char in '<>:"|?*' for char in part) for part in path.parts), 'unsafe package member: ' + repr(name))
    reserved = {'CON', 'PRN', 'AUX', 'NUL', *(f'COM{i}' for i in range(1, 10)), *(f'LPT{i}' for i in range(1, 10)),
                *(f'{prefix}{digit}' for prefix in ('COM', 'LPT') for digit in '¹²³')}
    require(all(part.split('.')[0].rstrip(' .').upper() not in reserved for part in path.parts), 'reserved portable package member')
    return unicodedata.normalize('NFC', name).casefold()


def source_population(source_root, commit):
    names = set()
    for row in git(source_root, 'ls-tree', '-r', '-z', '--full-tree', commit).split(b'\0'):
        if not row: continue
        metadata, raw_name = row.split(b'\t', 1); name = raw_name.decode('utf-8')
        if name not in SOURCE_ENTRIES and not name.startswith(SOURCE_TREES): continue
        mode, kind, _ = metadata.split()
        require(kind == b'blob' and mode in (b'100644', b'100755'), 'independent Git source is not a regular blob: ' + name)
        safe_name(name); names.add(name)
    require(SOURCE_ENTRIES <= names and all(any(name.startswith(prefix) for name in names) for prefix in SOURCE_TREES),
            'independent Git tree is missing the portable source contract')
    return names


def inspect_archive(archive_path, source_root, commit):
    raw = Path(archive_path).read_bytes()
    require(re.fullmatch('[0-9a-f]{40}', commit) is not None, 'exact commit SHA required')
    members = {}; aliases = {}; modes = {}
    with zipfile.ZipFile(archive_path) as archive:
        require(len(archive.infolist()) < 2000 and sum(i.file_size for i in archive.infolist()) < 256 * 1024 * 1024, 'bounded evaluator archive required')
        for info in archive.infolist():
            require(info.filename.startswith(PREFIX) and not info.is_dir(), 'unexpected archive layout')
            name = info.filename[len(PREFIX):]; safe_name(name)
            require(name not in members, 'duplicate package member: ' + name)
            for end in range(1, len(PurePosixPath(name).parts) + 1):
                prefix = '/'.join(PurePosixPath(name).parts[:end]); alias = safe_name(prefix)
                require(alias not in aliases or aliases[alias] == prefix, 'case/normalization path collision')
                aliases[alias] = prefix
            mode = info.external_attr >> 16
            require(stat.S_IFMT(mode) in (0, stat.S_IFREG), 'archive link/nonregular member')
            members[name] = archive.read(info); modes[name] = mode
    manifest = json.loads(members['EVALUATOR_SOURCE.json'])
    require(manifest['schema'] == 'steelmoth-native-evaluator/v1', 'wrong evaluator manifest')
    require(manifest['source']['commit'] == commit, 'archive commit differs')
    tree = git(source_root, 'rev-parse', commit + '^{tree}').decode().strip()
    require(manifest['source']['tree'] == tree, 'archive tree differs')
    files = manifest['files']; require(set(members) == set(files) | {'EVALUATOR_SOURCE.json', 'SHA256SUMS.txt'}, 'unlisted or missing archive files')
    for name, expected in files.items():
        require(sha(members[name]) == expected, 'manifest content hash differs: ' + name)
    source = manifest['source']; require(set(source['fileSha256']) == set(source['gitBlobSha1']), 'source identity maps differ')
    expected_sources = source_population(source_root, commit)
    require(set(source['fileSha256']) == expected_sources, 'archive source population differs from the independent Git tree')
    for name, expected in source['fileSha256'].items():
        require(name in files and files[name] == expected, 'source file does not agree with package: ' + name)
        payload = members[name]
        blob = hashlib.sha1(b'blob ' + str(len(payload)).encode() + b'\0' + payload).hexdigest()
        require(blob == source['gitBlobSha1'][name], 'source Git blob hash differs: ' + name)
        require(git(source_root, 'show', commit + ':' + name) == payload, 'source differs from independently read Git blob: ' + name)
    checksum_names = set()
    for line in members['SHA256SUMS.txt'].decode().splitlines():
        expected, name = line.split('  ', 1)
        require(name not in checksum_names and name in members and sha(members[name]) == expected, 'checksum mismatch or duplicate: ' + name)
        checksum_names.add(name)
    require(checksum_names == set(members) - {'SHA256SUMS.txt'}, 'checksum list does not cover the complete archive')
    launcher = manifest['launcher']; require(launcher['target'] in LAUNCHERS, 'unknown launcher target')
    executable_name, signature, format_name = LAUNCHERS[launcher['target']]
    require(launcher['executable'] == executable_name, 'launcher name does not match target')
    require(files[launcher['executable']] == launcher['sha256'], 'launcher hash differs')
    require(set(files) - set(source['fileSha256']) == {launcher['executable']}, 'unexpected non-source payload')
    executable = members[launcher['executable']]
    require(executable.startswith(signature), 'missing ' + format_name + ' executable')
    require(manifest['disposition'] == {'draft': True, 'hold': True, 'autoWebGPUPromoted': False, 'physicalGPUAccepted': False, 'ownerAccepted': False}, 'portable disposition cannot grant acceptance')
    return members, modes, manifest, {'archiveSha256': sha(raw), 'archiveBytes': len(raw), 'sourceCommit': commit, 'sourceTree': tree,
        'verifiedGitBlobFiles': len(source['fileSha256']), 'independentGitSourcePopulation': len(expected_sources), 'verifiedManifestFiles': len(files),
        'verifiedChecksumEntries': len(checksum_names), 'target': launcher['target'], 'launcherSha256': launcher['sha256']}


def write_json(path, value):
    Path(path).write_text(json.dumps(value, indent=2, sort_keys=True, allow_nan=False) + '\n')


def run(args):
    out = args.out.resolve(); require(not out.exists(), 'new output directory required; retain original attempts'); out.mkdir(parents=True)
    report = {'schema': 'steelmoth-independent-portable-execution/v1', 'ok': False, 'physicalAcceptance': False, 'ownerAcceptance': False,
        'startedAt': dt.datetime.now(dt.timezone.utc).isoformat(), 'host': platform.platform(), 'campaigns': [],
        'boundary': 'Independent archive/Git/source audit, actual supported-host standalone execution and optional ordinary extracted gameplay. Cross-compilation never substitutes for execution. Hosted software gameplay is not physical performance or owner visual acceptance.'}
    proc = None
    try:
        members, modes, manifest, audit = inspect_archive(args.archive, args.source_root, args.commit)
        report['archive'] = audit
        extracted = out / 'extracted' / 'steelmoth-native-evaluator'; extracted.mkdir(parents=True)
        for name, data in members.items():
            path = extracted / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_bytes(data)
            path.chmod(0o755 if modes[name] & 0o111 else 0o644)
        report['extraction'] = {'directory': str(extracted), 'files': len(members), 'allHashesMatch': all(sha((extracted / n).read_bytes()) == sha(b) for n, b in members.items())}
        if not args.execute:
            require(not args.campaign, '--campaign requires --execute')
            report['execution'] = {'status': 'NOT RUN', 'reason': 'archive-only verification requested'}
            report['ok'] = True
            return report
        expected_target = {'Windows': 'windows-amd64', 'Linux': 'linux-amd64'}.get(platform.system())
        require(manifest['launcher']['target'] == expected_target and platform.machine().lower() in ('x86_64', 'amd64'), 'actual host must match the packaged launcher target')
        executable = extracted / manifest['launcher']['executable']; executable.chmod(0o755)
        checked = subprocess.run([str(executable), '-verify-only'], cwd=extracted, capture_output=True, text=True, timeout=30)
        (out / 'launcher-verify.log').write_text(checked.stdout + checked.stderr)
        require(checked.returncode == 0 and args.commit in checked.stderr + checked.stdout, 'actual launcher did not verify exact source')
        report['execution'] = {'status': 'PASS', 'verifyExitCode': checked.returncode, 'nativeTarget': expected_target}
        proc = subprocess.Popen([str(executable), '-no-browser', '-port', '0'], cwd=extracted, stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT, text=True, bufsize=1, start_new_session=os.name != 'nt')
        lines = queue.Queue(); transcript = []
        def reader():
            for line in proc.stdout:
                transcript.append(line); lines.put(line)
        thread = threading.Thread(target=reader, daemon=True); thread.start()
        deadline = time.monotonic() + 30; origin = None
        while time.monotonic() < deadline and not origin:
            if proc.poll() is not None: raise RuntimeError('standalone launcher exited during startup')
            try: line = lines.get(timeout=.2)
            except queue.Empty: continue
            match = re.search(r'http://127\.0\.0\.1:(\d+)/index\.html\?rendererBackend=webgpu', line)
            if match: origin = 'http://127.0.0.1:' + match.group(1)
        require(bool(origin), 'standalone launcher did not publish its loopback origin')
        source = {'commit': args.commit, 'tree': audit['sourceTree'], 'runtimeFileSha256': manifest['source']['fileSha256']}
        report['servedSource'] = verify_origin(extracted, origin, source)
        for backend in args.campaign:
            campaign_out = out / ('gameplay-' + backend)
            command = [sys.executable, str(ROOT / 'tools/run_native_gameplay_campaign.py'), '--root', str(extracted),
                '--external-origin', origin, '--backend', backend, '--adapter', 'software', '--software-profile', args.software_profile,
                '--mode', 'campaign', '--out', str(campaign_out), '--timeout', str(args.timeout),
                '--native-effect-profile', args.native_effect_profile]
            if args.browser: command.extend(['--browser', args.browser])
            with (out / ('gameplay-' + backend + '.log')).open('w') as log:
                result = subprocess.run(command, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, timeout=args.timeout + 120)
            payload = json.loads((campaign_out / 'report.json').read_text()) if (campaign_out / 'report.json').exists() else {}
            row = {'backend': backend, 'returnCode': result.returncode, 'ok': payload.get('ok') is True,
                'report': str(campaign_out / 'report.json'), 'sourceCommit': payload.get('source', {}).get('commit'),
                'nativeEffectProfile': args.native_effect_profile,
                'campaignChecks': len(payload.get('campaign', {}).get('checks', [])),
                'rooms': len(payload.get('campaign', {}).get('rooms', [])), 'objectives': len(payload.get('campaign', {}).get('objectives', []))}
            report['campaigns'].append(row); write_json(out / 'report.json', report)
            require(result.returncode == 0 and row['ok'] and row['sourceCommit'] == args.commit and row['rooms'] == 9 and row['objectives'] == 27,
                'extracted ordinary gameplay failed: ' + backend)
        report['servedSourceAfter'] = verify_origin(extracted, origin, source)
        require(report['servedSource'] == report['servedSourceAfter'], 'standalone served source changed during execution')
        require(proc.poll() is None, 'standalone launcher unexpectedly exited')
        report['ok'] = True
    except Exception as error:
        report['error'] = str(error); report['ok'] = False
    finally:
        if proc:
            if proc.poll() is None:
                if os.name == 'nt': proc.terminate()
                else: proc.send_signal(signal.SIGINT)
                try: proc.wait(timeout=10)
                except subprocess.TimeoutExpired: proc.kill(); proc.wait(timeout=10)
            report['launcherExitCode'] = proc.returncode
            if os.name != 'nt' and proc.returncode != 0: report['ok'] = False; report['shutdownError'] = 'standalone host did not exit cleanly on SIGINT'
            if 'thread' in locals(): thread.join(timeout=1)
            (out / 'launcher-server.log').write_text(''.join(transcript))
        report['finishedAt'] = dt.datetime.now(dt.timezone.utc).isoformat(); write_json(out / 'report.json', report)
        files = sorted(p for p in out.rglob('*') if p.is_file() and p.name != 'SHA256SUMS.txt')
        (out / 'SHA256SUMS.txt').write_text(''.join(sha(p.read_bytes()) + '  ' + p.relative_to(out).as_posix() + '\n' for p in files))
    return report


def main():
    p = argparse.ArgumentParser(description=__doc__); p.add_argument('--archive', type=Path, required=True)
    p.add_argument('--source-root', type=Path, default=ROOT); p.add_argument('--commit', required=True); p.add_argument('--out', type=Path, required=True)
    p.add_argument('--execute', action='store_true'); p.add_argument('--campaign', choices=('webgpu', 'webgl2', 'auto'), action='append', default=[])
    p.add_argument('--software-profile', default='swiftshader-vulkan', choices=('baseline', 'forced-webgpu', 'swiftshader-vulkan', 'vulkan', 'vulkan-from-angle'))
    p.add_argument('--native-effect-profile', choices=('default','all'), default='default')
    p.add_argument('--browser'); p.add_argument('--timeout', type=int, default=1800)
    args = p.parse_args()
    if len(set(args.campaign)) != len(args.campaign) or not 60 <= args.timeout <= 3600: p.error('unique campaigns and timeout60..3600 required')
    if args.native_effect_profile == 'all' and args.campaign != ['webgpu']: p.error('all effects requires exactly one WebGPU campaign')
    report = run(args); print(json.dumps({k: v for k, v in report.items() if k not in ('servedSource', 'servedSourceAfter')}))
    return 0 if report['ok'] else 1


if __name__ == '__main__': raise SystemExit(main())
