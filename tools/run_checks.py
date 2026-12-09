#!/usr/bin/env python3
from __future__ import annotations
import argparse, json, os, shlex, shutil, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PY = sys.executable

CHECKS = [
    ("native-capability-lifecycle", "regression", ["node", "tools/validate_native_capability_lifecycle.js"]),
    ("native-atlas-lifecycle", "regression", ["node", "tools/validate_webgpu_atlas_lifecycle.js"]),
    ("native-scene-clock", "regression", ["node", "tools/validate_native_scene_clock.js"]),
    ("native-atmosphere", "regression", ["node", "tools/validate_webgpu_atmosphere.js"]),
    ("native-effects-capture", "regression", [PY, "tools/validate_native_effect_capture.py"]),
    ("native-frame-accounting", "regression", ["node", "tools/validate_native_frame_accounting.js"]),
    ("native-grade-domain-audit", "regression", ["node", "tools/validate_native_grade_audit.js"]),
    ("native-frame-timing", "regression", ["node", "tools/validate_native_frame_timing.js"]),
    ("native-frame-evidence", "regression", [PY, "tools/validate_native_frame_benchmark.py"]),
    ("native-dark-bloom-radius", "regression", ["node", "tools/validate_webgpu_dark_bloom_radius.js"]),
    ("native-night-grade", "regression", ["node", "tools/validate_native_night_grade.js"]),
    ("native-scene-effects", "regression", ["node", "tools/validate_webgpu_scene_effects.js"]),
    ("native-firefox-evidence", "regression", [PY, "tools/validate_native_gameplay_firefox.py"]),
    ("native-portable-independent", "regression", [PY, "tools/validate_native_evaluator_verification.py"]),
    ("native-portable-integrity", "regression", [PY, "tools/validate_native_evaluator.py"]),
    ("native-dark-bloom-dispatch", "regression", ["node", "tools/validate_webgpu_dark_bloom_dispatch.js"]),
    ("native-campaign-evidence", "regression", [PY, "tools/validate_native_gameplay_campaign.py"]),
    ("native-effect-units", "regression", ["node", "tools/validate_webgpu_effect_native_units.js"]),
    ("python-compile", "source", [PY, "-m", "compileall", "-q", "tools"]),
    ("js-game", "source", ["node", "--check", "engine/game.js"]),
    ("js-editor", "source", ["node", "--check", "engine/editor.js"]),
    ("js-surfacefx", "source", ["node", "--check", "engine/surfacefx.js"]),
    ("js-foliagefx", "source", ["node", "--check", "engine/foliagefx.js"]),
    ("js-render-transform", "source", ["node", "--check", "engine/render_transform.js"]),
    ("js-pseudo-depth", "source", ["node", "--check", "engine/pseudo_depth.js"]),
    ("js-render-transform-integration", "source", ["node", "--check", "engine/render_transform_integration.js"]),
    ("js-render-scene", "source", ["node", "--check", "engine/render_scene.js"]),
    ("js-render-transform-scene-adapter", "source", ["node", "--check", "engine/render_transform_scene_adapter.js"]),
    ("js-webgl2-scene-adapter", "source", ["node", "--check", "engine/webgl2_scene_adapter.js"]),
    ("js-webgpu-device", "source", ["node", "--check", "engine/webgpu_device.js"]),
    ("js-webgpu-resources", "source", ["node", "--check", "engine/webgpu_resources.js"]),
    ("js-webgpu-performance", "source", ["node", "--check", "engine/webgpu_performance.js"]),
    ("js-webgpu-validation", "source", ["node", "--check", "engine/webgpu_validation.js"]),
    ("js-webgpu-gbuffer", "source", ["node", "--check", "engine/webgpu_gbuffer.js"]),
    ("js-webgpu-ownership", "source", ["node", "--check", "engine/webgpu_ownership.js"]),
    ("js-webgpu-depth-hierarchy", "source", ["node", "--check", "engine/webgpu_depth_hierarchy.js"]),
    ("js-webgpu-lighting", "source", ["node", "--check", "engine/webgpu_lighting.js"]),
    ("js-webgpu-local-shadows", "source", ["node", "--check", "engine/webgpu_local_shadows.js"]),
    ("js-webgpu-forward-lighting", "source", ["node", "--check", "engine/webgpu_forward_lighting.js"]),
    ("js-sm702-forward-fixtures", "source", ["node", "--check", "tools/sm702_forward_fixtures.js"]),
    ("js-webgpu-transparent-fx", "source", ["node", "--check", "engine/webgpu_transparent_fx.js"]),
    ("js-webgpu-water", "source", ["node", "--check", "engine/webgpu_water.js"]),
    ("js-webgpu-foliage", "source", ["node", "--check", "engine/webgpu_foliage.js"]),
    ("js-webgpu-clusters", "source", ["node", "--check", "engine/webgpu_clusters.js"]),
    ("js-webgpu-dominance", "source", ["node", "--check", "engine/webgpu_dominance.js"]),
    ("js-webgpu-transition-state", "source", ["node", "--check", "engine/webgpu_transition_state.js"]),
    ("js-webgpu-gtao", "source", ["node", "--check", "engine/webgpu_gtao.js"]),
    ("js-webgpu-gtao-readback", "source", ["node", "--check", "engine/webgpu_gtao_readback.js"]),
    ("js-webgpu-ssgi", "source", ["node", "--check", "engine/webgpu_ssgi.js"]),
    ("js-webgpu-volumetrics", "source", ["node", "--check", "engine/webgpu_volumetrics.js"]),
    ("js-sm603-ssgi-fixtures", "source", ["node", "--check", "tools/sm603_ssgi_fixtures.js"]),
    ("js-backend-runtime", "source", ["node", "--check", "engine/backend_runtime.js"]),
    ("js-sm505-presenter", "source", ["node", "--check", "engine/webgpu_scene_presenter.js"]),
    ("js-render-harness", "source", ["node", "--check", "engine/render_harness.js"]),
    ("js-render-fixture-adapter", "source", ["node", "--check", "engine/render_fixture_adapter.js"]),
    ("js-webapp", "source", ["node", "--check", "webapp.js"]),
    ("js-service-worker", "source", ["node", "--check", "sw.js"]),
    ("clean-package-source-safety", "regression", [PY, "tools/test_clean_package_sources.py"]),
    ("planning", "regression", [PY, "tools/validate_planning.py"]),
    ("render-transform", "regression", ["node", "tools/validate_render_transform.js"]),
    ("render-transform-contract", "regression", [PY, "tools/validate_render_transform_contract.py"]),
    ("pseudo-depth", "regression", ["node", "tools/validate_pseudo_depth.js"]),
    ("pseudo-depth-contract", "regression", [PY, "tools/validate_pseudo_depth_contract.py"]),
    ("render-scene", "regression", ["node", "tools/validate_render_scene.js"]),
    ("render-scene-contract", "regression", [PY, "tools/validate_render_scene_contract.py"]),
    ("webgpu-lifecycle", "regression", ["node", "tools/validate_webgpu_lifecycle.js"]),
    ("webgpu-contract", "regression", [PY, "tools/validate_webgpu_contract.py"]),
    ("sm505-presentation", "regression", ["node", "tools/validate_sm505_presentation.js"]),
    ("sm505-reselection-observer", "regression", [PY, "tools/validate_sm505_reselection_observer.py"]),
    ("native-scene-fallback", "regression", ["node", "tools/validate_native_scene_fallback.js"]),
    ("native-material-coverage", "regression", ["node", "tools/validate_native_material_coverage.js"]),
    ("native-forward-geometry", "regression", ["node", "tools/validate_native_forward_geometry.js"]),
    ("native-water-coverage", "regression", ["node", "tools/validate_sm505_water_coverage.js"]),
    ("native-water-snapshot", "regression", ["node", "tools/validate_native_water_snapshot.js"]),
    ("native-presentation-queue", "regression", ["node", "tools/validate_native_presentation_queue.js"]),
    ("native-foliage-snapshot", "regression", ["node", "tools/validate_sm505_foliage_snapshot.js"]),
    ("native-water-capture", "regression", ["node", "tools/validate_native_water_capture.js"]),
    ("native-foliage-receiver-capture", "regression", ["node", "tools/validate_native_foliage_receiver_capture.js"]),
    ("native-readback-cleanup", "regression", ["node", "tools/validate_native_readback_cleanup.js"]),
    ("native-foliage-motion", "regression", ["node", "tools/validate_native_foliage_motion.js"]),
    ("native-foliage-controls", "regression", ["node", "tools/validate_native_foliage_controls.js"]),
    ("sm505-scene-scale", "regression", ["node", "tools/validate_sm505_scene_scale.js"]),
    ("sm505-native-units", "regression", ["node", "tools/validate_sm505_native_units.js"]),
    ("sm505-raster-anchor", "regression", ["node", "tools/validate_sm505_raster_anchor.js"]),
    ("sm505-ownership-units", "regression", ["node", "tools/validate_sm505_ownership_units.js"]),
    ("sm505-dso-world-scale", "regression", ["node", "tools/validate_sm505_dso_world_scale.js"]),
    ("sm505-uploads", "regression", ["node", "tools/validate_sm505_uploads.js"]),
    ("sm505-exclusive-ownership", "regression", ["node", "tools/validate_sm505_exclusive_ownership.js"]),
    ("sm505-presenter-lifecycle", "regression", ["node", "tools/validate_sm505_presenter_lifecycle.js"]),
    ("sm505-frame-completion", "regression", ["node", "tools/validate_sm505_frame_completion.js"]),
    ("sm505-failure-snapshots", "regression", ["node", "tools/validate_sm505_failure_snapshots.js"]),
    ("sm505-self-reconstruction", "regression", ["node", "tools/validate_sm505_self_reconstruction.js"]),
    ("sm505-self-probe", "regression", ["node", "tools/validate_sm505_self_probe.js"]),
    ("js-sm505-self-reconstruction-probe", "source", ["node", "--check", "tools/sm505_self_reconstruction_probe.js"]),
    ("js-sm505-lifecycle-probe", "source", ["node", "--check", "tools/sm505_lifecycle_probe.js"]),
    ("sm505-lifecycle-probe", "regression", ["node", "tools/validate_sm505_lifecycle_probe.js"]),
    ("sm505-physical-guard", "regression", [PY, "tools/validate_sm505_physical_guard.py"]),
    ("js-sm505-capture-stages", "source", ["node", "--check", "tools/sm505_capture_stages.js"]),
    ("js-sm505-post-replay", "source", ["node", "--check", "tools/sm505_replay_post.js"]),
    ("js-sm505-receiver-probe", "source", ["node", "--check", "tools/sm505_receiver_probe.js"]),
    ("js-sm505-normal-benchmark", "source", ["node", "--check", "tools/sm505_normal_benchmark.js"]),
    ("sm505-normal-benchmark", "regression", ["node", "tools/validate_sm505_normal_benchmark.js"]),
    ("sm505-normal-benchmark-provenance", "regression", [PY, "tools/validate_sm505_normal_benchmark.py"]),
    ("sm505-capture-formats", "regression", [PY, "tools/validate_sm505_capture_formats.py"]),
    ("sm505-light-stream", "regression", ["node", "tools/validate_sm505_light_stream.js"]),
    ("sm505-streamed-lighting", "regression", ["node", "tools/validate_sm505_streamed_lighting.js"]),
    ("sm205-light-queue", "regression", ["node", "tools/validate_sm205_light_queue.js"]),
    ("js-sm505-visibility-probe", "source", ["node", "--check", "tools/sm505_visibility_probe.js"]),
    ("js-sm505-emissive-probe", "source", ["node", "--check", "tools/sm505_emissive_probe.js"]),
    ("sm505-emissive-probe", "regression", ["node", "tools/validate_sm505_emissive_probe.js"]),
    ("sm505-firefox-safeguards", "regression", [PY, "tools/validate_sm505_firefox.py"]),
    ("sm505-background-receiver", "regression", ["node", "tools/validate_sm505_background_receiver.js"]),
    ("sm505-inspection-preset", "regression", ["node", "tools/validate_sm505_inspection_preset.js"]),
    ("sm505-deployment", "regression", [PY, "tools/validate_sm505_deployment_contract.py"]),
    ("webgpu-resources", "regression", ["node", "tools/validate_webgpu_resources.js"]),
    ("webgpu-resources-contract", "regression", [PY, "tools/validate_webgpu_resources_contract.py"]),
    ("webgpu-performance", "regression", ["node", "tools/validate_webgpu_performance.js"]),
    ("webgpu-performance-contract", "regression", [PY, "tools/validate_webgpu_performance_contract.py"]),
    ("webgpu-validation", "regression", ["node", "tools/validate_webgpu_validation.js"]),
    ("webgpu-validation-contract", "regression", [PY, "tools/validate_webgpu_validation_contract.py"]),
    ("webgpu-gbuffer", "regression", ["node", "tools/validate_webgpu_gbuffer.js"]),
    ("webgpu-gbuffer-contract", "regression", [PY, "tools/validate_webgpu_gbuffer_contract.py"]),
    ("webgpu-ownership", "regression", ["node", "tools/validate_webgpu_ownership.js"]),
    ("webgpu-ownership-contract", "regression", [PY, "tools/validate_webgpu_ownership_contract.py"]),
    ("webgpu-depth-hierarchy", "regression", ["node", "tools/validate_webgpu_depth_hierarchy.js"]),
    ("webgpu-depth-hierarchy-contract", "regression", [PY, "tools/validate_webgpu_depth_hierarchy_contract.py"]),
    ("webgpu-lighting", "regression", ["node", "tools/validate_webgpu_lighting.js"]),
    ("webgpu-lighting-contract", "regression", [PY, "tools/validate_webgpu_lighting_contract.py"]),
    ("webgpu-local-shadows", "regression", ["node", "tools/validate_webgpu_local_shadows.js"]),
    ("webgpu-local-shadows-contract", "regression", [PY, "tools/validate_webgpu_local_shadows_contract.py"]),
    ("webgpu-transparent-fx", "regression", ["node", "tools/validate_webgpu_transparent_fx.js"]),
    ("webgpu-transparent-fx-contract", "regression", [PY, "tools/validate_webgpu_transparent_fx_contract.py"]),
    ("webgpu-water", "regression", ["node", "tools/validate_webgpu_water.js"]),
    ("webgpu-water-contract", "regression", [PY, "tools/validate_webgpu_water_contract.py"]),
    ("webgpu-foliage", "regression", ["node", "tools/validate_webgpu_foliage.js"]),
    ("webgpu-foliage-contract", "regression", [PY, "tools/validate_webgpu_foliage_contract.py"]),
    ("webgpu-clusters", "regression", ["node", "tools/validate_webgpu_clusters.js"]),
    ("webgpu-clusters-contract", "regression", [PY, "tools/validate_webgpu_clusters_contract.py"]),
    ("webgpu-dominance", "regression", ["node", "tools/validate_webgpu_dominance.js"]),
    ("webgpu-dominance-contract", "regression", [PY, "tools/validate_webgpu_dominance_contract.py"]),
    ("webgpu-dark-bloom-contract", "regression", [PY, "tools/validate_webgpu_dark_bloom_contract.py"]),
    ("webgpu-dark-bloom-temporal-contract", "regression", [PY, "tools/validate_webgpu_dark_bloom_temporal_contract.py"]),
    ("webgpu-visibility-contract", "regression", [PY, "tools/validate_webgpu_visibility_contract.py"]),
    ("sm303-browser-diagnostics", "regression", [PY, "tools/test_webgpu_dso_browser_diagnostics.py"]),
    ("webgpu-transition", "regression", ["node", "tools/validate_webgpu_transition.js"]),
    ("webgpu-transition-contract", "regression", [PY, "tools/validate_webgpu_transition_contract.py"]),
    ("webgpu-gtao", "regression", ["node", "tools/validate_webgpu_gtao.js"]),
    ("webgpu-gtao-contract", "regression", [PY, "tools/validate_webgpu_gtao_contract.py"]),
    ("sm601-gtao-readback", "regression", ["node", "tools/validate_sm601_gtao_readback.js"]),
    ("sm601-gtao-adoption-contract", "regression", [PY, "tools/validate_sm601_gtao_adoption_contract.py"]),
    ("sm601-gtao-browser-discovery", "regression", [PY, "tools/validate_sm601_gtao_browser_discovery.py"]),
    ("webgpu-ssgi", "regression", ["node", "tools/validate_webgpu_ssgi.js"]),
    ("sm700-volumetrics-reference", "regression", ["node", "tools/validate_webgpu_volumetrics.js"]),
    ("sm602-ssgi-lifecycle", "regression", ["node", "tools/validate_sm602_ssgi_lifecycle.js"]),
    ("sm603-ssgi-stabilization", "regression", ["node", "tools/validate_webgpu_ssgi_stabilization.js"]),
    ("sm702-forward-lighting", "regression", ["node", "tools/validate_sm702_forward_lighting.js"]),
    ("sm702-transparent-materials", "regression", ["node", "tools/validate_sm702_transparent_materials.js"]),
    ("sm702-forward-fixtures", "regression", ["node", "tools/validate_sm702_forward_fixtures.js"]),
    ("sm702-target-report-provenance", "regression", [PY, "tools/validate_sm702_target_report.py", "--self-test"]),
    ("sm603-target-report-provenance", "regression", [PY, "tools/validate_sm603_target_report.py", "--self-test"]),
    ("render-harness", "regression", [PY, "tools/validate_render_harness.py"]),
    ("render-capture-failure-diagnostics", "regression", [PY, "tools/test_render_capture_failure.py"]),
    ("render-harness-stage-diagnostics", "regression", ["node", "tools/test_render_harness_stages.js"]),
    ("webgl2-benchmark", "regression", [PY, "tools/validate_webgl2_benchmark.py"]),
    ("webgpu-target-benchmark-contract", "regression", [PY, "tools/validate_webgpu_target_benchmark_contract.py"]),
    ("render-fixtures", "regression", [PY, "tools/validate_render_fixtures.py", "--repeat", "3"]),
    ("webapp-v123", "regression", [PY, "tools/validate_webapp_v123.py"]),
    ("surface-coherence-v123", "regression", [PY, "tools/validate_v123_surface_coherence.py"]),
    ("renderer-v120", "regression", [PY, "tools/validate_renderer_v120.py"]),
    ("material-v2", "regression", [PY, "tools/validate_material_v2.py"]),
    ("ghost-material", "regression", [PY, "tools/validate_ghost_material_v120.py"]),
    ("visual-material", "regression", [PY, "tools/validate_visual_material_v120.py"]),
    ("v122-coherence", "regression", [PY, "tools/validate_v122_coherence.py"]),
    ("v112-regression", "regression", [PY, "tools/validate_v1_1_2.py"]),
    ("glsl-software", "glsl", [PY, "tools/validate_glsl_v120.py"]),
]

def run_one(name: str, group: str, cmd: list[str]) -> dict:
    started = time.time()
    exe = cmd[0]
    if os.path.sep not in exe and shutil.which(exe) is None:
        return {"name":name,"group":group,"command":cmd,"returncode":127,"duration_s":0,"stdout":"","stderr":f"required executable not found: {exe}"}
    env = os.environ.copy()
    env.setdefault("PYTHONUTF8", "1")
    p = subprocess.run(cmd, cwd=ROOT, text=True, capture_output=True, env=env)
    return {"name":name,"group":group,"command":cmd,"returncode":p.returncode,"duration_s":round(time.time()-started,3),"stdout":p.stdout,"stderr":p.stderr}

def write_report(path: Path|None, payload: dict) -> None:
    if not path: return
    path = path if path.is_absolute() else ROOT/path
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2)+"\n", encoding="utf-8")

def main() -> int:
    ap=argparse.ArgumentParser(description="Steel Moth stable local/CI verification entrypoint")
    ap.add_argument("--group", action="append", choices=["source","regression","glsl"], help="group(s) to run; default: source+regression")
    ap.add_argument("--report", type=Path)
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--self-test-failure", action="store_true", help="exercise structured failure capture without mutating repository files")
    args=ap.parse_args()
    if args.list:
        for n,g,c in CHECKS: print(f"{g:10} {n:28} {shlex.join(c)}")
        return 0
    if args.self_test_failure:
        r=run_one("deliberate-failure-probe","self-test",[PY,"-c","import sys; print('probe stdout'); print('probe stderr', file=sys.stderr); sys.exit(17)"])
        ok=(r["returncode"]==17 and "probe stdout" in r["stdout"] and "probe stderr" in r["stderr"])
        payload={"schema":"steelmoth-ci-report/v1","mode":"failure-probe","ok":ok,"checks":[r]}
        write_report(args.report,payload)
        print("CI failure-contract self-test:","PASS" if ok else "FAIL")
        if not ok: print(json.dumps(r,indent=2))
        return 0 if ok else 1
    groups=set(args.group or ["source","regression"])
    results=[]
    for name,group,cmd in CHECKS:
        if group not in groups: continue
        print(f"\n== {name} [{group}] ==")
        r=run_one(name,group,cmd);results.append(r)
        if r["stdout"]: print(r["stdout"],end="" if r["stdout"].endswith("\n") else "\n")
        if r["stderr"]: print(r["stderr"],file=sys.stderr,end="" if r["stderr"].endswith("\n") else "\n")
        print(f"exit={r['returncode']} duration={r['duration_s']}s")
    failed=[r for r in results if r["returncode"]!=0]
    payload={"schema":"steelmoth-ci-report/v1","groups":sorted(groups),"ok":not failed,"failed":[r["name"] for r in failed],"checks":results}
    write_report(args.report,payload)
    print(f"\nSteel Moth verification: {'PASS' if not failed else 'FAIL'} ({len(results)-len(failed)}/{len(results)} checks passed)")
    return 1 if failed else 0

if __name__=="__main__":
    raise SystemExit(main())


