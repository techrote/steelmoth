#!/usr/bin/env python3
"""Independently verify the preserved 668 ordinary-game timing artifacts.

Reads the original Actions ZIPs without executing their contents. Checks every
SHA256SUMS entry, source agreement with the independently verified portable,
all retained timestamp arithmetic, paired control/output identity and PNG bytes.
This verifier does not rerun the game or qualify physical hardware.
"""
import argparse, collections, hashlib, io, json, math, pathlib, statistics, zipfile

COMMIT = "668d68189d0f0a38e676aff13ce9ef6d72c5f32d"
TREE = "8c7d2992febfb624f2490cedf84bba321fa5530d"
ARTIFACTS = {
    "room0_off": (16239030345, "50faf6dc2afbd58494980b308cecf8f099f1ef1e00229430ecb7d88722f7b7b1", 0, "off"),
    "room1_off": (16236734828, "fed2be45f157a26229d0a3f42d5cfdf75df4d55fea641345e9d33bb02c84e6e7", 1, "off"),
    "room1_all": (16238585871, "bc207aa0669fc966698cb1f1cc8f13173a2aa3936d7c78ae7b13952f06c52d9b", 1, "all"),
}

def digest(data):
    return hashlib.sha256(data).hexdigest()

def equal_float(actual, expected):
    assert isinstance(actual, (int, float)) and math.isfinite(actual)
    assert math.isclose(actual, expected, rel_tol=1e-12, abs_tol=1e-8), (actual, expected)

def stats(values):
    assert values and all(math.isfinite(x) and x >= 0 for x in values)
    ordered = sorted(values)
    n = len(ordered)
    return {"count": n, "meanMs": sum(ordered) / n,
            "medianMs": ordered[math.ceil(n * .5) - 1],
            "p95Ms": ordered[math.ceil(n * .95) - 1],
            "minMs": ordered[0], "maxMs": ordered[-1]}

def verify_stats(values, reported):
    calculated = stats(values)
    assert set(calculated) == set(reported)
    for key, value in calculated.items():
        equal_float(reported[key], value)
    return calculated

def verify_room(room, path, expected_source):
    raw = path.read_bytes()
    aid, expected_outer, room_index, profile = ARTIFACTS[room]
    expected_submissions = 32 if profile == 'all' else 28
    assert digest(raw) == expected_outer
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        names = archive.namelist()
        assert len(names) == len(set(names))
        assert all(not n.startswith("/") and ".." not in pathlib.PurePosixPath(n).parts for n in names)
        files = {n: archive.read(n) for n in names if not n.endswith("/")}
    report = json.loads(files["report.json"])
    assert report["ok"] and report["sourceUnchanged"]
    assert report["configuration"]["room"] == room_index
    assert report["configuration"]["effectProfile"] == profile
    assert not report["physicalAcceptance"] and not report["performanceAcceptance"]
    assert not report["javascriptExceptions"]
    observer_events = report["browserEvents"]
    assert len(observer_events) == 18
    for event in observer_events:
        params = event.get("params",{})
        assert event.get("method") == "Runtime.consoleAPICalled"
        assert params.get("type") == "info"
        args = params.get("args",[])
        assert len(args) == 2 and args[0].get("value") == "NATIVE_EFFECT_OBSERVER_PHASE"
        assert args[0].get("type") == args[1].get("type") == "string"
        assert isinstance(args[1].get("value"),str)
    assert report["source"]["commit"] == COMMIT and report["source"]["tree"] == TREE
    runtime = report["source"]["runtimeFileSha256"]
    assert len(runtime) == 76
    assert all(expected_source.get(p) == h for p, h in runtime.items())
    assert runtime == report["sourceAfter"]["runtimeFileSha256"]
    assert report["source"]["observerSha256"] == report["sourceAfter"]["observerSha256"]
    checksum_count = 0
    for line in files["SHA256SUMS.txt"].decode().splitlines():
        if not line.strip():
            continue
        sha, name = line.split(maxsplit=1)
        name = name.lstrip("*")
        assert digest(files[name]) == sha, name
        checksum_count += 1
    for script in ("native_gameplay_campaign.js", "native_frame_timing.js", "native_effect_capture.js"):
        assert digest(files["injected-" + script]) == report["source"]["observerSha256"][script]
    assert len(report["captures"]) == 6
    for capture in report["captures"]:
        assert capture["presentationBackend"] == "webgpu"
        assert capture["canvas"] == [960, 540]
        assert digest(files[capture["file"]]) == capture["sha256"]
    final_png_hashes = {x["sha256"] for x in report["captures"]}
    assert len(final_png_hashes) == 1
    assert report["cleanup"]["controlsRestored"]
    identity = report["inputIdentity"]
    assert identity["extent"] == [960, 540] and identity["quality"] == "Medium"
    assert math.isfinite(identity["logicalTimeMs"]) and identity["logicalTimeMs"] > 0
    assert report["ordinaryProgress"] == identity["progress"]
    expected_order = [(0, "reference"), (0, "bounded"), (1, "bounded"),
                      (1, "reference"), (2, "reference"), (2, "bounded")]
    assert [(c["repeat"], c["mode"]) for c in report["cases"]] == expected_order
    pair_cases = {}
    case_summaries = []
    fixed_configuration = None
    common_fingerprint = None
    common_labels = None
    total_submissions = 0
    for case in report["cases"]:
        repeat, mode, result = case["repeat"], case["mode"], case["result"]
        label = f"r{repeat + 1}-{mode}"
        assert json.loads(files[label + ".json"]) == case
        assert result["ok"] and not result["errors"]
        assert not result["physicalAcceptance"] and not result["performanceAcceptance"]
        cfg = result["configuration"]
        assert cfg["samples"] == 30 and cfg["warmup"] == 10
        assert cfg["kernelMode"] == mode and cfg["label"] == label
        assert cfg["inputIdentity"] == identity
        expected_effects = {"gtao":"Off","ssgi":"Off","atmosphere":"Off","waterLighting":False,
                            "foliageLighting":False,"shadowEdges":"Soft","presentationGrade":"Night"}
        if profile == "all":
            expected_effects.update(gtao="Medium",ssgi="Medium",atmosphere="Medium",
                                    waterLighting=True,foliageLighting=True)
        assert cfg["effects"] == expected_effects
        assert all(cfg["renderSettings"].get(k) == v for k, v in identity["authoredSettings"].items())
        # RenderScene adds the actual room-completion ambient value to authored graphics.
        assert set(cfg["renderSettings"]) - set(identity["authoredSettings"]) == {"ambient"}
        assert math.isfinite(cfg["renderSettings"]["ambient"])
        held = {k: v for k, v in cfg.items() if k not in ("kernelMode", "label")}
        if fixed_configuration is None:
            fixed_configuration = held
        assert held == fixed_configuration
        fingerprint = result["sceneFingerprintBefore"]
        assert len(fingerprint) == 64 and fingerprint == result["sceneFingerprintAfter"]
        if common_fingerprint is None:
            common_fingerprint = fingerprint
        assert fingerprint == common_fingerprint
        assert set(result["world"]) == {"sha256","format","width","height","bytes"}
        assert {k:v for k,v in result["world"].items() if k!="sha256"} == {
            "format":"rgba16float","width":960,"height":540,"bytes":960*540*8}
        assert len(result["world"]["sha256"]) == 64
        int(result["world"]["sha256"],16)
        if profile == "off":
            assert result["world"]["sha256"] == identity["frozenHDRSha256"]
        else:
            # The initializer freezes optional-Off HDR. Combined quality deliberately
            # differs; exact same-quality paired world/residual equality is checked below.
            assert result["world"]["sha256"] != identity["frozenHDRSha256"]
        assert result["darkBloom"]["kernelMode"] == mode
        assert result["frameAccounting"] == {
            "completedDelta": 40, "droppedDelta": 0, "retained": 30, "warmup": 10}
        assert result["timestampDiagnostics"]["supported"]
        assert len(result["rawFrames"]) == len(result["coverage"]) == 30
        commands, spans, callbacks = [], [], []
        per_submission = collections.defaultdict(list)
        per_frame = collections.defaultdict(list)
        for frame, coverage in zip(result["rawFrames"], result["coverage"]):
            assert frame["gpuTiming"]["supported"] and not frame["gpuTiming"]["readbackPending"]
            assert len(frame["passes"]) == 1
            scope = frame["passes"][0]
            assert scope["gpuAvailable"] and scope["name"] == "ordinary-renderer"
            items = scope["commandSpans"]
            assert len(items) == coverage["submissions"] == coverage["commandBuffers"] == expected_submissions
            assert coverage["restored"] and coverage["unmeasuredSubmissions"] == 0
            assert frame["gpuTiming"]["commandSpanCount"] == expected_submissions
            assert frame["gpuTiming"]["commandSpanQueryCount"] == 2 * expected_submissions
            assert frame["gpuTiming"]["queueSpanQueryCount"] == 2
            assert frame["gpuTiming"]["queryCount"] == 2 + 2 * expected_submissions
            assert scope["commandSubmissionCount"] == expected_submissions
            labels = [" + ".join(x["metadata"]["labels"]) for x in items]
            if common_labels is None:
                common_labels = labels
            assert labels == common_labels
            frame_labels = collections.defaultdict(float)
            for index, item in enumerate(items):
                assert item["gpuAvailable"] and item["index"] == item["readIndex"] == index
                assert item["metadata"]["submission"] == index + 1
                assert item["queryStart"] == 2 + 2 * index and item["queryEnd"] == 3 + 2 * index
                assert math.isfinite(item["gpuMs"]) and item["gpuMs"] >= 0
                label_key = labels[index]
                per_submission[label_key].append(item["gpuMs"])
                frame_labels[label_key] += item["gpuMs"]
            command_sum = sum(x["gpuMs"] for x in items)
            equal_float(scope["commandGpuMs"], command_sum)
            equal_float(scope["queueSpanGpuMs"], scope["gpuMs"])
            assert scope["queueSpanGpuMs"] + 1e-8 >= command_sum
            assert frame["cpu"]["scenePrepMs"] is None and frame["cpu"]["encodingMs"] is None
            commands.append(command_sum)
            spans.append(scope["queueSpanGpuMs"])
            callbacks.append(scope["cpuCallbackMs"])
            for key, value in frame_labels.items():
                per_frame[key].append(value)
            total_submissions += len(items)
        for reported, calculated in zip(result["commandGpuMs"], commands):
            equal_float(reported, calculated)
        for reported, calculated in zip(result["queueSpanGpuMs"], spans):
            equal_float(reported, calculated)
        command_stats = verify_stats(commands, result["statistics"]["commandGpu"])
        span_stats = verify_stats(spans, result["statistics"]["queueSpanGpu"])
        verify_stats(callbacks, result["statistics"]["callbackWall"])
        assert set(per_submission) == set(result["commandBreakdown"])
        for key, values in per_submission.items():
            verify_stats(values, result["commandBreakdown"][key])
        per_frame_stats = {key: stats(values) for key, values in per_frame.items()}
        equal_float(sum(s["meanMs"] for s in per_frame_stats.values()), command_stats["meanMs"])
        pair_cases[(repeat, mode)] = result
        case_summaries.append({
            "repeat": repeat, "mode": mode, "commandGpu": command_stats,
            "queueSpanGpu": span_stats, "perFrameCommandLabelTotals": per_frame_stats,
            "uploadCallsAndSourceBytesPerFrame": result["coverage"][0]["uploads"],
            "worldSha256": result["world"]["sha256"],
            "darkBloomSha256": result["darkBloom"]["sha256"],
            "samples": len(commands), "coveredSubmissions": expected_submissions * len(commands)})
    for comparison in report["comparisons"]:
        repeat = comparison["repeat"]
        reference = pair_cases[(repeat, "reference")]
        bounded = pair_cases[(repeat, "bounded")]
        assert comparison["matchedQuality"]
        assert reference["world"] == bounded["world"]
        assert reference["darkBloom"]["sha256"] == bounded["darkBloom"]["sha256"]
        assert reference["darkBloom"]["pixels"] == bounded["darkBloom"]["pixels"]
        assert comparison["sceneSha256"] == common_fingerprint
        assert comparison["worldSha256"] == reference["world"]["sha256"]
        assert comparison["darkBloomSha256"] == reference["darkBloom"]["sha256"]
        for suffix, field in (("MeanMs", "meanMs"), ("P95Ms", "p95Ms")):
            equal_float(comparison["referenceCommand" + suffix], reference["statistics"]["commandGpu"][field])
            equal_float(comparison["boundedCommand" + suffix], bounded["statistics"]["commandGpu"][field])
        equal_float(comparison["meanReductionPercent"],
                    100 * (1 - bounded["statistics"]["commandGpu"]["meanMs"] /
                           reference["statistics"]["commandGpu"]["meanMs"]))
        equal_float(comparison["p95ReductionPercent"],
                    100 * (1 - bounded["statistics"]["commandGpu"]["p95Ms"] /
                           reference["statistics"]["commandGpu"]["p95Ms"]))
        equal_float(comparison["referenceQueueSpanMeanMs"], reference["statistics"]["queueSpanGpu"]["meanMs"])
        equal_float(comparison["boundedQueueSpanMeanMs"], bounded["statistics"]["queueSpanGpu"]["meanMs"])
    assert len(report["comparisons"]) == 3
    assert total_submissions == expected_submissions * 180
    return {
        "profileKey": room, "room": room_index, "effectProfile": profile, "roomKey": identity["room"], "artifactId": aid,
        "artifactUrl": f"https://github.com/techrote/steelmoth/actions/runs/48200935247/artifacts/{aid}",
        "outerActionsZipSha256": expected_outer, "artifactBytes": len(raw),
        "artifactGitBlobSha1": hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest(),
        "reportSha256": digest(files["report.json"]), "verifiedChecksumEntries": checksum_count,
        "verifiedRuntimeFiles": len(runtime), "browser": report["browser"], "adapter": report["adapter"],
        "fixedConfiguration": fixed_configuration, "comparisons": report["comparisons"],
        "finalCompositorPngByteIdenticalAcrossAllSixCases": True,
        "finalCompositorPngSha256": next(iter(final_png_hashes)),
        "perFrameSubmissionLabels": common_labels, "coveredSamples": 180,
        "coveredCommandSubmissions": total_submissions, "cases": case_summaries,
        "noJavaScriptOrUnexpectedBrowserEvents": True, "observerInfoEventCount": len(observer_events), "controlsRestored": True}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--portable-verification", type=pathlib.Path, required=True)
    for key in ARTIFACTS:
        parser.add_argument("--"+key.replace("_","-"), type=pathlib.Path, required=True)
    parser.add_argument("--out", type=pathlib.Path, required=True)
    args = parser.parse_args()
    portable = json.loads(args.portable_verification.read_text())
    assert portable["ok"] and portable["crossPlatformSourceBytesEqual"]
    assert portable["artifacts"][0]["source"] == {"commit": COMMIT, "tree": TREE}
    expected = portable["artifacts"][0]["sourceRuntimeFileSha256"]
    rooms = [verify_room(key, getattr(args, key), expected) for key in ARTIFACTS]
    result = {
        "schema": "steelmoth-native-timing-independent-verification/v1", "ok": True,
        "source": {"commit": COMMIT, "tree": TREE}, "workflowRun": 48200935247,
        "portableVerificationGitBlob": "c23db224bc0c70991886094176ab7f5fc804731c",
        "verifierSha256": digest(pathlib.Path(__file__).read_bytes()),
        "rooms": rooms, "coveredSamples": 540, "coveredCommandSubmissions": 15840,
        "boundary": "Actual production WebGPU renderer replay of two fixed scenes reached through ordinary gameplay. All results use a hosted SwiftShader software Vulkan adapter at 960x540, Medium static quality, unchanged authored render settings and Night presentation grade, with explicit optional-Off and all-Medium/receiver-On profiles. Each reference/bounded pair keeps its own full quality settings identical; effects-Off versus effects-On is not a matched-quality optimization comparison. Reference versus bounded Dark Bloom preserves exact HDR/residual hashes and byte-identical compositor PNGs. The sum of atomic per-submit GPU timestamp spans excludes CPU scene preparation, inter-submit host gaps and separate queue uploads. Queue-span GPU timestamps, callback wall time and map latency are distinct. This is matched-quality software evidence and does not establish a physical GPU frame budget, physical vendor compatibility, real-time playability or owner acceptance.",
        "statisticsPolicy": "Reported P50 and P95 use nearest-rank order statistics; P50 is the lower middle observation for an even sample count. All means, quantiles, span sums, coverage counts and paired reduction arithmetic were recomputed independently from retained raw frames.",
        "commandLabelPolicy": "The original commandBreakdown is per-submission statistics. Shared labels occur multiple times per frame, so adding those means would undercount. This verification also supplies perFrameCommandLabelTotals by summing every matching span inside each frame before calculating statistics. Labels identify production command buffers and may encompass several passes.",
        "knownMaterialLimitation": "This exact 668 checkpoint predates the RGBA-to-scalar water-mask correction: authored wet fields were incorrectly dry. Measurements are valid for this source and cannot substitute for remeasuring the corrected wet runtime.",
        "physicalAcceptance": False, "performanceAcceptance": False,
        "ownerAcceptance": False, "autoWebGPUPromoted": False}
    args.out.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")
    print(json.dumps({"ok": True, "output": str(args.out),
                      "rooms": [{"room": r["room"], "verifiedChecksumEntries": r["verifiedChecksumEntries"],
                                 "coveredSamples": r["coveredSamples"], "coveredCommandSubmissions": r["coveredCommandSubmissions"],
                                 "pngIdentical": r["finalCompositorPngByteIdenticalAcrossAllSixCases"],
                                 "meanReductionPercent": [x["meanReductionPercent"] for x in r["comparisons"]]}
                                for r in rooms]}))
if __name__ == "__main__":
    main()

