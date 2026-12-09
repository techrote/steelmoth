#!/usr/bin/env python3
"""Independently audit retained ordinary native timing without executing the ZIP.

Checks exact Git blobs, checksums, every raw timestamp/span and recomputed
nearest-rank distribution, paired settings/HDR/residual/final PNG identity.
It cannot establish physical acceptance or extend an observation's boundary.
"""
from __future__ import annotations
import argparse
import collections
import hashlib
import json
import math
from pathlib import Path, PurePosixPath
import subprocess
import zipfile


def digest(data):
    return hashlib.sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def statistics(values):
    require(bool(values) and all(type(v) in (int, float) and math.isfinite(v) and v >= 0 for v in values), 'finite retained observations required')
    ordered = sorted(values); n = len(values)
    return {'count': n, 'meanMs': sum(values) / n,
            'medianMs': ordered[math.ceil(n * .5) - 1], 'p95Ms': ordered[math.ceil(n * .95) - 1],
            'minMs': ordered[0], 'maxMs': ordered[-1]}


def compare_stats(actual, values, label):
    expected = statistics(values)
    for key, value in expected.items():
        require(type(actual.get(key)) in (int, float) and math.isfinite(actual[key]) and
                math.isclose(value, actual[key], rel_tol=1e-10, abs_tol=1e-8), 'raw statistics differ: ' + label + '/' + key)
    return expected


def git(root, *args):
    return subprocess.run(['git', '-C', str(root), *args], check=True, capture_output=True, timeout=30).stdout


def verify(path, source_root, commit):
    raw = Path(path).read_bytes()
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        require(len(names) == len(set(names)), 'duplicate ZIP entry')
        require(all(not n.startswith('/') and '..' not in PurePosixPath(n).parts and '\\' not in n for n in names), 'unsafe ZIP name')
        files = {n: archive.read(n) for n in names if not n.endswith('/')}
    report = json.loads(files['report.json'])
    require(report['ok'] is True and report['sourceUnchanged'] is True, 'actual successful unchanged-source run required')
    require(report['physicalAcceptance'] is False and report['performanceAcceptance'] is False, 'software report cannot grant physical acceptance')
    require(not report.get('javascriptExceptions'), 'unexpected JavaScript exceptions')
    source = report['source']; require(source['commit'] == commit, 'source commit mismatch')
    tree = git(source_root, 'rev-parse', commit + '^{tree}').decode().strip()
    require(source['tree'] == tree, 'source tree mismatch')
    tree_files = {}
    for row in git(source_root, 'ls-tree', '-r', '-z', '--full-tree', commit).split(b'\0'):
        if row:
            metadata, name = row.split(b'\t', 1); tree_files[name.decode('utf-8')] = metadata.split()
    entry_files = {'index.html', 'style.css', 'webapp.js', 'sw.js', 'manifest.webmanifest',
                   'DEPLOYMENT_MANIFEST.json', 'game_manifest.json', 'WEBAPP_VERSION.txt'}
    expected_runtime = {name for name in tree_files if name in entry_files or
        (len(PurePosixPath(name).parts) == 2 and ((name.startswith('engine/') and name.endswith('.js')) or
                                               (name.startswith('game_data/') and name.endswith('.json')))) or
        name.startswith(('assets/generated/', 'icons/'))}
    hashes = source['runtimeFileSha256']
    require(entry_files <= expected_runtime and set(hashes) == expected_runtime, 'runtime population differs from the independent Git tree')
    for name, expected in hashes.items():
        require(tree_files[name][:2] in ([b'100644', b'blob'], [b'100755', b'blob']), 'runtime source is not a regular Git blob: ' + name)
        require(digest(git(source_root, 'show', commit + ':' + name)) == expected, 'runtime Git blob mismatch: ' + name)
    for key in ('runtimeFileSha256', 'observerSha256', 'commit', 'tree'):
        require(source[key] == report['sourceAfter'][key], 'source drift: ' + key)
    checksums = {}
    for line in files['SHA256SUMS.txt'].decode().splitlines():
        if not line.strip():
            continue
        expected, name = line.split(maxsplit=1); name = name.lstrip('*')
        require(name not in checksums and name in files and digest(files[name]) == expected, 'checksum mismatch/duplicate: ' + name)
        checksums[name] = expected
    require(set(checksums) == set(files) - {'SHA256SUMS.txt'}, 'checksum inventory does not cover the whole artifact')
    for name, expected in source['observerSha256'].items():
        require(digest(git(source_root, 'show', commit + ':tools/' + name)) == expected, 'observer Git blob mismatch: ' + name)
        injected = 'injected-' + name
        if injected in files:
            require(digest(files[injected]) == expected, 'injected observer mismatch: ' + name)
    config = report['configuration']; samples = config['samples']; warmup = config['warmup']; repeats = config['repeats']
    require(type(samples) is int and samples >= 2 and type(warmup) is int and warmup >= 1 and type(repeats) is int and repeats >= 1, 'bounded sample configuration required')
    cases = report['cases']; require(len(cases) == repeats * 2, 'paired population incomplete')
    expected_order = [(r, mode) for r in range(repeats) for mode in (('reference', 'bounded') if r % 2 == 0 else ('bounded', 'reference'))]
    require([(x['repeat'], x['mode']) for x in cases] == expected_order, 'alternating paired order differs')
    summaries = []; pairs = collections.defaultdict(dict); total_submissions = 0
    for row in cases:
        result = row['result']; mode = row['mode']
        require(result['ok'] is True and result['physicalAcceptance'] is False and result['performanceAcceptance'] is False, 'failed/overstated case')
        require(result['configuration']['kernelMode'] == mode and result['configuration']['samples'] == samples and result['configuration']['warmup'] == warmup, 'requested case identity differs')
        require(result['timestampDiagnostics']['supported'] is True, 'timestamps unavailable')
        require(result['frameAccounting'] == {'warmup': warmup, 'retained': samples, 'completedDelta': warmup + samples, 'droppedDelta': 0}, 'frame population differs')
        require(result['sceneFingerprintBefore'] == result['sceneFingerprintAfter'], 'scene changed within case')
        require(len(result['rawFrames']) == samples and len(result['coverage']) == samples, 'retained frame population incomplete')
        values = {'commandGpu': [], 'queueSpanGpu': [], 'callbackWall': []}; breakdown = collections.defaultdict(list)
        for frame, coverage in zip(result['rawFrames'], result['coverage']):
            require(coverage['restored'] is True and coverage['unmeasuredSubmissions'] == 0, 'submission observer coverage failure')
            require(len(frame['passes']) == 1, 'unexpected total pass population')
            p = frame['passes'][0]; spans = p['commandSpans']
            require(len(spans) == p['commandSubmissionCount'] == coverage['submissions'] and len(spans) > 0, 'command spans omit production submissions')
            total_submissions += len(spans)
            for span in spans:
                require(span['gpuAvailable'] is True and math.isfinite(span['gpuMs']) and span['gpuMs'] >= 0, 'unavailable/nonfinite command timestamp')
                breakdown[' + '.join(span['metadata']['labels'])].append(span['gpuMs'])
            require(math.isclose(sum(span['gpuMs'] for span in spans), p['commandGpuMs'], rel_tol=1e-10, abs_tol=1e-8), 'command sum differs from raw spans')
            for key, field in [('commandGpu', 'commandGpuMs'), ('queueSpanGpu', 'queueSpanGpuMs'), ('callbackWall', 'cpuCallbackMs')]:
                values[key].append(p[field])
        verified_stats = {key: compare_stats(result['statistics'][key], observations, key) for key, observations in values.items()}
        verified_breakdown = {key: compare_stats(result['commandBreakdown'][key], observations, key) for key, observations in breakdown.items()}
        require(set(verified_breakdown) == set(result['commandBreakdown']), 'submission label population differs')
        item = {'repeat': row['repeat'], 'mode': mode, 'statistics': verified_stats,
                'individualSubmissionStatistics': verified_breakdown,
                'uploadsPerFrame': result['coverage'][0]['uploads'],
                'allUploadRowsEqual': all(c['uploads'] == result['coverage'][0]['uploads'] for c in result['coverage']),
                'worldSha256': result['world']['sha256'], 'darkBloomSha256': result['darkBloom']['sha256']}
        boundary = result['configuration'].get('frameBoundary', 'replay')
        require(boundary in ('replay', 'ordinary'), 'unknown frame boundary')
        if boundary == 'ordinary':
            ordinary = result.get('ordinaryFrames', [])
            require(len(ordinary) == samples, 'missing original Game.render frame boundaries')
            fields = ('completeFrameWallMs', 'renderCallWallMs', 'nativeDrainWallMs', 'cpuScenePrepMs',
                      'cpuSceneSubmitMs', 'cpuSynchronousTotalMs', 'lastHostCompletionWaitMs')
            for frame in ordinary:
                require(frame.get('schema') == 'steelmoth-ordinary-frame-boundary/v1' and frame.get('restored') is True, 'ordinary frame observer identity or restoration failed')
                require(frame['completedDelta'] == frame['submittedDelta'] == 1 and frame['droppedDelta'] == 0, 'ordinary frame completion population differs')
                require(all(type(frame[k]) in (int, float) and math.isfinite(frame[k]) and frame[k] >= 0 for k in fields), 'nonfinite original frame boundary')
                require(math.isclose(frame['cpuScenePrepMs'] + frame['cpuSceneSubmitMs'], frame['cpuSynchronousTotalMs'], rel_tol=1e-8, abs_tol=1e-6), 'original CPU phase sum differs')
                require(frame['renderCallWallMs'] <= frame['completeFrameWallMs'] + 1e-6 and frame['lastHostCompletionWaitMs'] <= frame['nativeDrainWallMs'] + 1e-6, 'original frame nested intervals inconsistent')
            item['ordinaryStatistics'] = {key: compare_stats(result['ordinaryStatistics'][key], [frame[key] for frame in ordinary], key) for key in fields}
        else:
            require(not result.get('ordinaryFrames'), 'replay cannot claim ordinary CPU construction coverage')
        if 'frameBoundary' in result['configuration']:
            resource_totals = collections.Counter()
            for coverage in result['coverage']:
                resources = coverage.get('resources', {})
                require(resources.get('restored') is True and bool(resources.get('calls')), 'resource observer restoration or population missing')
                calls = resources['calls']; walls = resources['synchronousCallWallMs']
                require(set(calls) == set(walls), 'resource call/wall population mismatch')
                require(all(type(n) is int and n >= 0 for n in calls.values()), 'resource counts must be nonnegative integers')
                require(all(type(ms) in (int, float) and math.isfinite(ms) and ms >= 0 for ms in walls.values()), 'resource call wall must be finite/nonnegative')
                for method, count in calls.items():
                    require(sum(n for label, n in resources['labels'].items() if label.startswith(method + ':')) == count, 'resource label counts differ')
                resource_totals.update(calls)
            item['resourceCreationCallsAcrossRetainedFrames'] = dict(resource_totals)
        summaries.append(item); pairs[row['repeat']][mode] = result
    comparisons = []
    for repeat, pair in sorted(pairs.items()):
        require(set(pair) == {'reference', 'bounded'}, 'missing pair')
        ref = pair['reference']; candidate = pair['bounded']
        for key in ('samples', 'warmup', 'effects', 'extent', 'room', 'inputIdentity', 'renderSettings', 'frameBoundary'):
            require(ref['configuration'].get(key) == candidate['configuration'].get(key), 'matched settings differ: ' + key)
        for key in ('world', 'darkBloom'):
            require(ref[key]['sha256'] == candidate[key]['sha256'], 'actual output bytes differ: ' + key)
        require(ref['sceneFingerprintBefore'] == candidate['sceneFingerprintBefore'], 'paired workload differs')
        old = ref['statistics']['commandGpu']; new = candidate['statistics']['commandGpu']
        comparisons.append({'repeat': repeat, 'referenceCommandMeanMs': old['meanMs'], 'boundedCommandMeanMs': new['meanMs'],
            'meanReductionPercent': 100 * (old['meanMs'] - new['meanMs']) / old['meanMs'],
            'referenceCommandP95Ms': old['p95Ms'], 'boundedCommandP95Ms': new['p95Ms'],
            'referenceQueueSpanMeanMs': ref['statistics']['queueSpanGpu']['meanMs'],
            'boundedQueueSpanMeanMs': candidate['statistics']['queueSpanGpu']['meanMs']})
    captures = report['captures']; require(len(captures) == len(cases), 'missing final compositor captures')
    for c in captures:
        require(c['presentationBackend'] == 'webgpu' and digest(files[c['file']]) == c['sha256'], 'capture bytes or native presentation mismatch')
    capture_hashes = {c['sha256'] for c in captures}; require(len(capture_hashes) == 1, 'final compositor images differ between kernels')
    require(report['cleanup']['controlsRestored'] is True, 'controls not restored')
    return {'schema': 'steelmoth-independent-timing-artifact/v2', 'ok': True, 'artifact': str(path), 'artifactSha256': digest(raw),
            'source': {'commit': commit, 'tree': tree}, 'verifiedRuntimeFiles': len(hashes), 'verifiedChecksumEntries': len(checksums),
            'configuration': config, 'browser': report['browser'], 'adapter': report['adapter'], 'cases': summaries,
            'comparisons': comparisons, 'retainedFrames': len(cases) * samples, 'coveredCommandSubmissions': total_submissions,
            'byteIdenticalFinalCompositor': True, 'finalPngSha256': next(iter(capture_hashes)),
            'physicalAcceptance': False, 'performanceAcceptance': False,
            'boundary': report['boundary'],
            'auditBoundary': 'Independent arithmetic/source/output verification of preserved artifacts; no new renderer execution and no broader timing or physical acceptance claim.'}


def main():
    p = argparse.ArgumentParser(description=__doc__); p.add_argument('--artifact', type=Path, required=True)
    p.add_argument('--source-root', type=Path, required=True); p.add_argument('--commit', required=True); p.add_argument('--out', type=Path, required=True)
    args = p.parse_args()
    if args.out.exists(): p.error('preserve previous audit; --out must be new')
    try: report = verify(args.artifact, args.source_root, args.commit)
    except Exception as error: report = {'ok': False, 'error': str(error), 'physicalAcceptance': False}
    args.out.parent.mkdir(parents=True, exist_ok=True); args.out.write_text(json.dumps(report, indent=2, sort_keys=True) + '\n')
    print(json.dumps({k: v for k, v in report.items() if k not in ('cases', 'browser', 'adapter')}))
    return 0 if report['ok'] else 1


if __name__ == '__main__': raise SystemExit(main())
