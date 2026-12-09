"""Matched historical/current renderer replay from ordinary moving game states."""
from __future__ import annotations
import hashlib
import json
import subprocess
from pathlib import Path

BASELINE = 'a95b3a9932ddfdbb6566e7423fde7565fcfb6c5a'
MODULES = [('webgpu_dark_bloom', 'SteelMothWebGPUDarkBloom'),
           ('webgpu_water', 'SteelMothWebGPUWater'),
           ('webgpu_foliage', 'SteelMothWebGPUFoliage'),
           ('webgpu_atmosphere', 'SteelMothWebGPUAtmosphere'),
           ('webgpu_scene_presenter', 'SteelMothWebGPUScenePresenter')]
# These modules supply the current ordinary capture/selection, not reference
# renderer shader or mathematical dependencies. Record their differences openly.
CAPTURE_PROVIDERS = {'engine/game.js', 'engine/webgl2_scene_adapter.js',
                     'engine/backend_runtime.js', 'engine/webgpu_device.js'}


def prepare_reference(root: Path):
    def git(*args):
        return subprocess.check_output(['git', '-C', str(root), *args], timeout=30)
    replaced = {'engine/' + name + '.js' for name, _ in MODULES}
    common, capture, modules = {}, {}, []
    names = git('ls-tree', '-r', '--name-only', BASELINE, 'engine').decode().splitlines()
    for name in names:
        if not name.endswith('.js') or name in replaced:
            continue
        before = git('show', BASELINE + ':' + name)
        after = (root / name).read_bytes()
        identity = {'referenceSha256': hashlib.sha256(before).hexdigest(),
                    'candidateSha256': hashlib.sha256(after).hexdigest()}
        if name in CAPTURE_PROVIDERS:
            capture[name] = identity
        else:
            if before != after:
                raise ValueError('Historical renderer dependency is not exact: ' + name)
            common[name] = identity['referenceSha256']
    for name, exported in MODULES:
        path = 'engine/' + name + '.js'
        source = git('show', BASELINE + ':' + path)
        modules.append({'path': path, 'exportName': exported,
                        'gitBlob': git('rev-parse', BASELINE + ':' + path).decode().strip(),
                        'sha256': hashlib.sha256(source).hexdigest(), 'source': source.decode('utf-8')})
    return {'schema': 'steelmoth-exact-renderer-reference/v1', 'commit': BASELINE,
            'tree': git('rev-parse', BASELINE + '^{tree}').decode().strip(),
            'modules': modules, 'unchangedDependencies': common,
            'currentOrdinaryCaptureProviders': capture,
            'boundary': 'Exact historical renderer source and byte-identical shared renderer dependencies. Inputs originate from the current original-game controller; this does not claim an independent full historical-application campaign.'}


def run_motion_captures(cdp, out, args, report, root, capture, write_json):
    from run_native_gameplay_campaign import run_effect_captures
    from PIL import Image
    import numpy as np
    journey = []
    for index in range(args.effect_room):
        item = cdp.evaluate(f'nativeCampaign.room({index})')
        journey.append(item)
        write_json(out / f'motion-journey-{index:02d}.json', item)
        cdp.evaluate('nativeCampaign.next()')
    cdp.evaluate("nativeCampaign.tap('Enter');nativeCampaign.render('ordinary motion room')")
    report['motionJourney'] = journey
    for name in ('native_effect_capture.js', 'native_motion_capture.js'):
        source = (root / 'tools' / name).read_text(encoding='utf-8')
        (out / ('injected-' + name)).write_text(source, encoding='utf-8')
        cdp.evaluate(source)
    bundle = prepare_reference(root)
    write_json(out / 'reference-renderer-source.json', bundle)
    cdp.evaluate('globalThis.nativeMotion=new SteelMothNativeMotionCapture.NativeMotionCapture(nativeCampaign);true')
    states, pairs = [], []

    def record(expression):
        item = cdp.evaluate(expression)
        item['capture'] = capture(cdp, out, f'motion-{item["index"]:02d}-{item["label"]}')
        report['captures'].append(item['capture'])
        states.append(item)
        scene = cdp.evaluate(f'nativeMotion.frames[{item["index"]}].scene')
        write_json(out / f'motion-scene-{item["index"]:02d}.json', scene)
        write_json(out / f'motion-state-{item["index"]:02d}.json', item)
        return item

    try:
        targets = cdp.evaluate('nativeMotion.begin()')
        record("nativeMotion.record('entry-stationary')")
        for index, target in enumerate(targets):
            record(f'nativeMotion.approach({index})')
            if target['kind'] == 'authored-foliage':
                cdp.evaluate(f'nativeMotion.beginDeparture({index})')
                for step in range(4):
                    record(f'nativeMotion.departStep({step})')
                record('nativeMotion.depart()')
            record('nativeMotion.recover(15,' + json.dumps(target['kind'] + '-recovery-250ms') + ')')
            record('nativeMotion.recover(105,' + json.dumps(target['kind'] + '-recovery-2000ms') + ')')
        record('nativeMotion.turn()')
        report['motionReference'] = cdp.evaluate('nativeMotion.prepareReference(' + json.dumps(bundle) + ')')
        for state in states:
            row = {'index': state['index'], 'label': state['label'], 'sceneSha256': state['sceneSha256']}
            for variant in ('reference', 'candidate'):
                item = cdp.evaluate(f'nativeMotion.replay({state["index"]},' + json.dumps(variant) + ')')
                shot = capture(cdp, out, f'paired-{state["index"]:02d}-{variant}')
                # The generic screenshot also reports the *live* final game
                # position. CapturedProgress above is the replayed state's truth.
                item['capture'] = shot; row[variant] = item
                report['captures'].append(shot)
                write_json(out / f'paired-{state["index"]:02d}-{variant}.json', item)
            if any(row['reference'][key] != row['candidate'][key] for key in ('sceneSha256', 'options', 'extent', 'quality', 'capturedProgress')):
                raise ValueError('Reference/candidate workload mismatch')
            a = np.asarray(Image.open(out / row['reference']['capture']['file']).convert('RGB'), dtype=np.int16)
            b = np.asarray(Image.open(out / row['candidate']['capture']['file']).convert('RGB'), dtype=np.int16)
            if a.shape != b.shape:
                raise ValueError('Paired screenshot extent mismatch')
            changed = np.any(a != b, axis=2)
            row['imageDifference'] = {'changedPixels': int(changed.sum()), 'pixels': int(changed.size),
                                     'meanAbsoluteRGB8': float(np.abs(a-b).mean()),
                                     'boundary': 'Difference records changed output, not graphical or physical acceptance.'}
            pairs.append(row)
    finally:
        try:
            result = cdp.evaluate('nativeMotion.finish()')
        except Exception as error:
            report['motionCleanupError'] = str(error)
            raise
        result['states'] = states
        result['matchedPairs'] = pairs
        report['motionCapture'] = result
        write_json(out / 'motion-comparison.json', result)
    if not result.get('ok') or len(pairs) != len(states):
        raise ValueError('Incomplete ordinary motion comparison population')
    # The same near-material final state gets all existing independent controls,
    # exact HDR grade pairs, actual receiver readbacks and authored mask checks.
    run_effect_captures(cdp, out, args, report, skip_journey=True)
