#!/usr/bin/env python3
"""Independently audit the preserved 668 campaign and Verification artifacts.

Reads original artifact ZIPs plus their extracted data directories and the
independently Git-verified portable source. This is an evidence verifier, not a
game driver. It cannot confer physical GPU, human visual, or performance approval.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import pathlib
import struct
import zipfile

COMMIT = "668d68189d0f0a38e676aff13ce9ef6d72c5f32d"
TREE = "8c7d2992febfb624f2490cedf84bba321fa5530d"
ARTIFACTS = {
    "campaign-webgpu": (16239510005, "9250fa79f7a029af174bb0e4ff61ae6ed8cebd94d8880c2b4c89d41c82dcecae"),
    "campaign-auto": (16237143518, "dfb17ae9cae440d7c6907013bd7137a2840ebfa05e7105111a24f747aad8cde6"),
    "campaign-webgl2": (16237012081, "69b3972f10e222e281f48d05476d60bfe634585c5684ab7499238eb1ae4f1da2"),
    "native-presentation": (16237590489, "01e67d4a7bfe53c06a25fee3000a64069095b661aafcbc28ec8155cee1fe70ba"),
    "core-verification": (16237461544, "7493ac60e6e752b493409f23fdd10defbf5eac7e5ef0a2113a4deb9b1d94578c"),
    "glsl-verification": (16237147716, "4daae2ea1143b89acce74e33dadfb88be4d2a74044c01c2af919763407e394b2"),
    "package-verification": (16235293916, "4b5101a0cb0765750548bdd99c06e02e5346310c69019cb309cea7752815430f"),
    "webgpu-browser-smoke": (16236807336, "d4b1a31715462aa88174e37d3c25c78a8da73fe875e7c44118ed338eaf114e43"),
    "render-transform-browser": (16235949652, "2be7c0ddf034fa27c37186975d06d4f2bbdc6e705ba2984058d34632802f1b49"),
}
OBSERVERS = {
    "native_gameplay_campaign.js": {"sha256": "c3e148cb638a607a0d8dd087fdec49ce6700a46bf99f200fdc9d20439a14288c", "gitBlobSha1": "98e3ddc90b315dc679b617c5509e9b6ce2e3cee0"},
    "run_native_gameplay_campaign.py": {"sha256": "0be7ddf5bcc0174a3e653f3a7b3b3843977723ad863793654452af267d114e7e", "gitBlobSha1": "eee0a34e7a87d51dea8b06e56e7cefddcff2c058"},
}
def sha(data):
    return hashlib.sha256(data).hexdigest()
def git_sha(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()
def read(path):
    return json.loads(path.read_text(encoding="utf-8"))
def require(condition, message):
    if not condition:
        raise AssertionError(message)
def safe_member(name):
    p = pathlib.PurePosixPath(name)
    require(not p.is_absolute() and ".." not in p.parts and "\\" not in name, "unsafe artifact path")
    return p
def archive_evidence(root, key):
    path = root / key / "artifact.zip"
    raw = path.read_bytes()
    artifact_id, expected = ARTIFACTS[key]
    require(sha(raw) == expected, key + " artifact transport digest")
    members = []
    with zipfile.ZipFile(path) as z:
        require(z.testzip() is None, key + " ZIP CRC")
        require(len(z.namelist()) == len(set(z.namelist())), key + " duplicate ZIP paths")
        for info in z.infolist():
            member = safe_member(info.filename)
            if info.is_dir():
                continue
            content = z.read(info)
            require((root / key / "data" / member).read_bytes() == content, key + " extracted bytes")
            members.append({"file": info.filename, "bytes": len(content), "sha256": sha(content)})
    return {"artifactId": artifact_id, "bytes": len(raw), "sha256": sha(raw), "gitBlobSha1": git_sha(raw), "members": members}
def checksum_manifest(directory):
    rows = []
    for line in (directory / "SHA256SUMS.txt").read_text().splitlines():
        if not line.strip():
            continue
        digest, name = line.split(maxsplit=1)
        name = name.lstrip("*")
        raw = (directory / safe_member(name)).read_bytes()
        require(sha(raw) == digest, "checksum " + name)
        rows.append({"file": name, "sha256": digest})
    return rows
def source_evidence(report, manifest):
    require(report["source"]["commit"] == COMMIT and report["source"]["tree"] == TREE, "report exact source identity")
    require(report["sourceUnchanged"] and report["sourceAfter"]["runtimeFileSha256"] == report["source"]["runtimeFileSha256"], "runtime unchanged")
    mapping = report["source"]["runtimeFileSha256"]
    require(len(mapping) == 76, "complete runtime mapping")
    require(all(manifest["source"]["fileSha256"][name] == digest for name, digest in mapping.items()), "runtime byte equality to Git-verified portable")
    require(report["source"]["observerSha256"] == {name: value["sha256"] for name, value in OBSERVERS.items()}, "observer bytes")
    return {"commit": COMMIT, "tree": TREE, "runtimeFileCount": len(mapping), "runtimeFileSha256": mapping, "observerSource": OBSERVERS, "sourceUnchanged": True, "reportedWorkingTreeStatus": report["source"]["status"]}
def campaign_evidence(root, backend, manifest, story):
    directory = root / ("campaign-" + backend) / "data"
    report = read(directory / "report.json")
    c = report["campaign"]
    source = source_evidence(report, manifest)
    require(report["ok"] and c["ok"], "campaign success")
    require(not report["physicalAcceptance"] and not report["performanceAcceptance"] and not c["visualAcceptance"], "acceptance boundary")
    require(not report["javascriptExceptions"], "unexpected JavaScript exceptions")
    expected_rooms = [room["key"] for room in story["rooms"]]
    expected_objectives = [obj["object_id"] for room in story["rooms"] for obj in room["objects"]]
    expected_fragments = ["fragment_" + room for room in expected_rooms]
    require(len(expected_rooms) == 9 and len(expected_objectives) == 27, "authored story counts")
    require([room["key"] for room in c["authoredRooms"]] == expected_rooms, "authored room order")
    require([room["key"] for room in c["rooms"]] == expected_rooms, "visited all authored rooms in order")
    require([obj["id"] for obj in c["objectives"]] == expected_objectives, "all objective events in authored order")
    require([x["id"] for x in c["collectibles"]] == expected_fragments, "all fragments")
    require(c["companions"] == [{"id": "mote", "room": "dusk_switchyard"}], "actual Mote recruitment")
    require([(x["from"], x["to"]) for x in c["transitions"]] == [(i, i+1) for i in range(8)], "eight real sequential doors")
    expected_backend = "webgpu" if backend == "webgpu" else "webgl2"
    for room in c["rooms"]:
        state = room["snapshot"]
        b = state["game"]["backend"]
        require(b["activeBackend"] == expected_backend and b["presentationBackend"] == expected_backend, "actual room backend")
        require(not b["autoWebGPUEnabled"], "Auto gate retained")
        require(room["end"]["frameErrorCount"] == 0, "room frame errors")
        if backend == "webgpu":
            require(b["webgpuPresenter"]["completedFrames"] > 0 and state["presentationCanvases"] == 1, "completed native presentation")
    progress = c["final"]["progress"]
    reloaded = report["reloadedProgress"]
    for state in [progress, reloaded]:
        require(set(state["completed"]) == set(expected_objectives), "all progress retained")
        require(set(state["collectibles"]) == set(expected_fragments), "fragments retained")
        require(state["released"] == ["mote"] and state["companions"] == [] and state["room"] == 8, "Mote release and final room retained")
    require(progress["frameErrorCount"] == 0 and reloaded["errors"] == 0, "frame and reload errors")
    require(len(c["checks"]) == 126 and all(x["ok"] for x in c["checks"]), "all 126 gameplay checks")
    checks = [x["name"] for x in c["checks"]]
    required = ["graphics modal blocks player movement", "pause control works", "pointer controls flashlight independently", "ordinary keyboard movement advances player", "editor undo restores room exactly", "editor redo restores edit exactly", "editor final restore preserves gameplay", "progress is persisted"]
    require(all(name in checks for name in required), "adversarial control/editor/save gates")
    controls = report["graphicsControls"]["controls"]
    require(len(controls) == 7 and all(x["count"] == 1 and not x["disabled"] for x in controls), "seven independent graphics controls")
    captures = []
    for capture in report["captures"]:
        raw = (directory / safe_member(capture["file"])).read_bytes()
        require(raw.startswith(b"\x89PNG\r\n\x1a\n"), "actual PNG capture")
        require(sha(raw) == capture["sha256"] and len(raw) == capture["bytes"], "capture bytes/digest")
        require(struct.unpack(">II", raw[16:24]) == (960, 540), "actual capture dimensions")
        captures.append(capture)
    native = None
    if backend == "webgpu":
        require(report["resize-small"]["canvas"] == [480,270] and report["resize-restored"]["canvas"] == [960,540], "native resize")
        require(report["switchToWebGL2"]["game"]["backend"]["presentationBackend"] == "webgl2", "explicit WebGL2 fallback selection")
        require(report["switchToWebGPU"]["game"]["backend"]["presentationBackend"] == "webgpu", "explicit native reselection")
        loss = report["deviceLoss"]
        require(loss["game"]["backend"]["presentationBackend"] == "webgl2", "true device.destroy fallback")
        require("destroyed" in loss["game"]["backend"]["fallbackReason"], "actual device.lost reason")
        require(all(x["ok"] and x["coordinatorClosed"] for x in report["resourceRetirementChecks"]), "native resource retirement")
        native = {"resizeSmall": [480,270], "resizeRestored": [960,540], "backendRoundTrip": ["webgpu","webgl2","webgpu"], "deviceLossFallback": "webgl2", "deviceLossBoundary": loss["boundary"], "retirementChecks": report["resourceRetirementChecks"], "optionalEffectsDuringThisCampaign": "Off; separate13-case effects artifact tests all-on lifecycle"}
    return {"requestedBackend": backend, "presentedBackendDuringCampaign": expected_backend, "ok": True, "source": source, "browser": report["browser"], "adapter": report["adapter"], "configuration": report["configuration"], "reportSha256": sha((directory / "report.json").read_bytes()), "checksumEntries": checksum_manifest(directory), "checks": checks, "roomOrder": expected_rooms, "objectiveOrder": expected_objectives, "doorTransitions": c["transitions"], "collectibles": c["collectibles"], "companions": c["companions"], "finalProgress": progress, "reloadedProgress": reloaded, "simulationSteps": c["simulationSteps"], "renderedFrames": c["renderedFrames"], "captures": captures, "graphicsControls": controls, "nativeLifecycle": native, "browserEvents": report["browserEvents"], "boundary": c["boundary"], "physicalAcceptance": False, "performanceAcceptance": False, "visualAcceptance": False}
def audit(args):
    root, portable = pathlib.Path(args.evidence_root), pathlib.Path(args.portable_root)
    manifest_path = portable / "EVALUATOR_SOURCE.json"
    manifest = read(manifest_path)
    require(manifest["source"]["commit"] == COMMIT and manifest["source"]["tree"] == TREE, "portable exact source")
    for name, digest in manifest["source"]["fileSha256"].items():
        raw = (portable / safe_member(name)).read_bytes()
        require(sha(raw) == digest and git_sha(raw) == manifest["source"]["gitBlobSha1"][name], "portable raw source " + name)
    archives = {key: archive_evidence(root, key) for key in ARTIFACTS}
    story = read(portable / "game_data/story.json")
    campaigns = [campaign_evidence(root, b, manifest, story) for b in ["webgpu", "auto", "webgl2"]]
    core = read(root / "core-verification/data/core-checks.json")
    package = read(root / "package-verification/data/clean-package.json")
    glsl = read(root / "glsl-verification/data/glsl-checks.json")
    probe = read(root / "core-verification/data/failure-probe.json")
    for report in [core, package, glsl]:
        require(report["ok"] and all(c["returncode"] == 0 for c in report["checks"]), "Verification check exit statuses")
    require(len(core["checks"]) == 160 and len(package["checks"]) == 79, "source/clean-package check coverage")
    require(probe["ok"] and probe["checks"][0]["returncode"] == 17, "negative-control failure was detected")
    require(not package["baseline_sha256_errors"], "clean package baseline hash errors")
    browser_reports = []
    for path in sorted((root / "webgpu-browser-smoke/data").glob("*.json")):
        report = read(path)
        require(report["ok"], "browser component " + path.name)
        browser_reports.append({"file": path.name, "schema": report["schema"], "ok": True, "sha256": sha(path.read_bytes()), "boundary": report.get("evidenceBoundary")})
    parity = read(root / "render-transform-browser/data/render-transform-browser.json")
    require(parity["ok"], "retained WebGL2 transform pixel parity")
    presentation = read(root / "native-presentation/data/report.json")
    require(presentation["ok"], "ordinary native presentation")
    source_evidence(presentation, manifest)
    return {"schema": "steelmoth-668-campaign-independent-verification/v1", "candidateCommit": COMMIT, "candidateTree": TREE, "candidateWorkflowRun": 48200935247, "verificationWorkflowRun": 48200935339, "ok": True, "disposition": "Draft/HOLD", "boundary": "Independent artifact-integrity, authored campaign, source-identity and gate audit on exact668. Automated fixed-step gameplay with selected real rendered frames is not human playtesting or real-time frame-budget evidence. All browser adapters are hosted software. This is pre-water-mask-correction evidence; a later runtime must be qualified under its own identity.", "physicalAcceptance": False, "ownerAcceptance": False, "autoPromotion": False, "portableManifestSha256": sha(manifest_path.read_bytes()), "portableSourceFilesVerified": len(manifest["source"]["fileSha256"]), "archives": archives, "campaigns": campaigns, "verification": {"sourceChecks": len(core["checks"]), "sourceChecksAllPass": True, "failureProbeExitCode": probe["checks"][0]["returncode"], "cleanPackageChecks": len(package["checks"]), "cleanPackage": {k:v for k,v in package.items() if k != "checks"}, "glsl": glsl, "browserComponentReports": browser_reports, "retainedWebGL2TransformParity": parity}, "firefox": {"independentAudit": "668-firefox-independent-verification.json", "nativeWebGPU": "Unavailable on the tested Windows software adapter; requested native run exits2 and exercises retained WebGL2 controls.", "softwareContextWebGL2": "All9 rooms/27 objectives/8 doors/9 fragments/Mote release/save-reload passed on exact668 runtime with separately recorded corrected969 observer.", "stockContext": "Hosted Windows context rejected AllowWebgl2:false; original failure artifacts are retained."}}
def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence-root", required=True)
    parser.add_argument("--portable-root", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    result = audit(args)
    pathlib.Path(args.output).write_text(json.dumps(result, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps({"ok": True, "candidateCommit": COMMIT, "campaigns": [{"backend": c["requestedBackend"], "checks": len(c["checks"]), "rooms": len(c["roomOrder"]), "objectives": len(c["objectiveOrder"]), "captures": len(c["captures"])} for c in result["campaigns"]], "sourceChecks": result["verification"]["sourceChecks"], "cleanPackageChecks": result["verification"]["cleanPackageChecks"], "rawArchives": len(result["archives"]), "output": args.output}))
if __name__ == "__main__":
    main()

