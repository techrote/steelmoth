# SM-505 WebGPU release validation

## 2026-12-09 completion 002 — playable candidate, Draft/HOLD

The cumulative candidate is [PR #126](https://github.com/techrote/steelmoth/pull/126),
branch `renaissance/native-webgpu-001`. Ordinary native presentation is
implemented and exercised through the original game. The October entries below
are retained adverse history; their missing-consumer statements do not describe
the current implementation.

The frozen intake is `a95b3a9932ddfdbb6566e7423fde7565fcfb6c5a`, tree
`f463d8f7641166b88cae8b08be10b2379ad53e1d`. Its native default and all-effects
nine-room campaigns each passed 126 checks. Completion checkpoint
`bdbcf656b20bb23c513b297e4d17bc36cb89e0f0`, tree
`f90344d47c2e46f5b26d9c2b034b80beefdce51f`, is independently identified in
[run 48407103542](https://github.com/techrote/steelmoth/actions/runs/48407103542).
Evidence from that checkpoint must not qualify subsequent source automatically.

| Obligation | Evidence and current boundary |
| --- | --- |
| Ordinary native canvas and real device loss | Passed at bdbcf on declared hosted software; candidate changes require exact-source rerun. |
| Firefox mandatory application behavior | Five ordinary startup/fallback fault cases passed; configured Firefox WebGL2 completed nine rooms and 27 objectives. |
| Firefox stock context/native capability | Stock runner context policy prevented WebGL2 bootstrap; configured native adapter was null. Exit 2 and requested-backend non-passes are retained. No native Firefox presentation acceptance. |
| Native atmosphere/foliage mechanisms | Actual production GPU probes passed 40 atmosphere and 32 foliage checks at bdbcf. These are mechanism fixtures, separate from graphical acceptance of the ordinary game. |
| Complete-frame timing | New ordinary-render boundary rejected bdbcf's changing light workload. The render-only wall-clock defect is corrected in subsequent source; failed raw evidence remains. No retained result from that failed comparison is usable. |
| Windows/Linux portable source and host | Both exact bdbcf archives/hosts verified; Linux executable also downloaded and run independently. Final source and extracted gameplay require their own complete records. |
| Environmental graphical effectiveness | Causal actor-source, cone, duplicate-albedo, water snapshot and thin-occluder corrections are implemented. Matched moving/stationary captures and independent effect controls must show their actual consequences; Original legibility and valid indirect donors remain explicit visual questions. |
| Physical acceptance | Unmet for this candidate: GTX 1650 SUPER 4 GB, 1920×1080, eight canonical scenes, 300 warm-up and 600 retained samples, three repeats, mean ≤12 ms and p95 ≤14.5 ms. Complete frame boundaries and GPU command spans are distinct fields. |
| Owner acceptance and production promotion | Unmet. No merge, release, Ready promotion or Auto change is authorized by this evidence. |

[Compatibility](NATIVE_WEBGPU_COMPATIBILITY_002.md),
[environment](NATIVE_WEBGPU_ENVIRONMENT_002.md),
[captured water and retained sources](NATIVE_WEBGPU_WATER_STATE_002.md),
[matched motion](NATIVE_WEBGPU_MOTION_COMPARISON_002.md),
[timing](NATIVE_WEBGPU_MATCHED_BENCHMARK.md) and
[portable evaluation](NATIVE_WEBGPU_EVALUATOR.md) define the current procedures.
The selected evaluator's embedded exact source, archive checksums and associated
workflow report take precedence over a floating branch head. Auto remains WebGL2;
all optional effects remain independently configurable and opt-in.

## 2026-10-31 engineering checkpoint — still blocked

The [overnight report](SM505_OVERNIGHT_2026-10-30.md) and subsequent
[background receiver diagnostic](SM505_BACKGROUND_RECEIVER.md) preserve separate
source/configuration evidence. Current candidate source is based on live main
`19701149` with original SM-505 history merged, on a dedicated branch; draft
[PR118](https://github.com/techrote/steelmoth/pull/118) remains unmerged.

**Gate C remains FAIL: no visual, performance or release acceptance.**
`AUTO_WEBGPU_ENABLED=false`; WebGL2 remains the default. No accepted physical
normal-game presentation campaign exists, and #50 remains open.

The [native-unit correction](SM505_NATIVE_UNITS.md) preserves internal material,
ownership, trace and topology consistency across presentation extents. The
WebGPU quality goal permits substantially different shadow proportions/output
from WebGL2; matching WebGL2 pixels or shadow lengths is not a visual acceptance
criterion. The b5 native diagnostic predates these corrections and cannot qualify
the corrected source. Development-v2 brightness controls remain user-approved
diagnostic settings and are excluded from release/performance qualification.

The earlier `9b5b932` single-box diagnostic recorded99.8575605% near-black
object-owned pixels. Source-identical CPU/GPU replay explains that output,
but its black fraction alone is not a grading-fault threshold for this dark game.
Production artistic defaults remain unchanged. The proven integration defect
was missing background material: all1,952,847 unowned pixels had zero raw light.

Native source `0a432bc` adds the non-owning background receiver. Its separate
dense-mixed development-v1 diagnostic passes12/12 receiver checks, including
unchanged ID/full depth/owned material, cone response and GPU/CPU error below
0.003. It still exposes two visual faults: opaque composition ignores SM307
visibility, and static material geometry is offset from background artwork in
both backends. This diagnostic does not pass visual acceptance. Version1's
ambient0.55/full cone150° inspection was rejected as too broad/bright; version2
uses0.18/35°/range900/intensity6 in the paused test harness only. Inspection
settings are excluded from all release/performance qualification.

Source implementation also repairs native light units, external-copy usage,
initialization/cancellation, exclusive ownership, stage order and nearest albedo.
The candidate retains coherent r30 cache identity and all newer main modules.
The [normal timing runner](SM505_NORMAL_PRESENTATION_BENCHMARK.md) is implemented
and CPU-tested but refuses physical timing without exact-source presentation
and visual qualification. The eight scenes × three runs ×300warm-up/600measured
matrix, complete native lifecycle/editor/ordering matrix, soak, cross-browser
acceptance and live PWA deployment remain unmet. Queue/command GPU targets remain
≤12ms mean/≤14.5ms p95; no diagnostic wall time is substituted for GPU time.

The dated audits below are historical and are not the current implementation
inventory or current accepted physical evidence.

Date: 2026-10-03  
Issue: #50 / SM-505  
Evaluated source: `19cca285fe7a3ae902626aa2e54c534dff5603ce`

## Latest source and issue reconciliation — 2026-10-18

**STILL BLOCKED — no `Auto` promotion.** Live [issue #50](https://github.com/techrote/steelmoth/issues/50) is open; reviewed `main` is `f0813d06946970c33ccbd7c5ac6e95f84c8dbdc4` (PR #115). `engine/webgpu_device.js` retains `AUTO_WEBGPU_ENABLED=false`, and `engine/backend_runtime.js` still exposes `presentationBackend=webgl2` when WebGPU is initialized. The ordinary `RenderSceneBridge` continues to replay through `WebGL2SceneAdapter`. There is still no accepted normal-game WebGPU presentation consumer and no source-matched physical game-presentation/fallback campaign.

**Changed since the October 3 checkpoint:** [PR #115](https://github.com/techrote/steelmoth/pull/115) reconciled the **repository source** cache identity. `sw.js`, `DEPLOYMENT_MANIFEST.json`, `DEPLOY.md` and `README_WEBAPP.md` now say `small-machine-web-v1.2.3-r29`, and the service-worker asset inventory includes the new SM-702 modules. Accordingly, the r26/r1 source-document conflict in the dated October 3 table below is **historical, not a present source-level failure**. No live-deployment cache migration, update-in-place/PWA, CDN/server headers, or clean-profile static-origin acceptance was performed in this reconciliation: Gate 5 remains **pending exact-candidate deployment verification**, not proven passed.

| Current release requirement | 2026-10-18 status |
| --- | --- |
| SM-405 functional/cross-browser staged parity | Accepted (PR #90); does not cover promoted normal-game presentation |
| SM-501 Medium/GTAO-off staged GTX1650S queue-span and source identity | Accepted (PR #92); must re-evaluate equivalence on a presentation candidate |
| `Auto` WebGPU selection **and** normal-game WebGPU presentation | **Missing / blocked** |
| Actual normal-game fallback, fresh-profile Chrome/Firefox on exact candidate | **Missing / blocked** |
| Source SW/deployment cache version consistency | Reconciled to r29 by PR #115 |
| Deployed/PWA cache update, final asset revisions and clean extraction | **Pending on exact presentation/release candidate** |
| First WebGPU-primary release / `Auto` promotion | **Not accepted** |

**Next release candidate must:** implement a normal-game WebGPU `RenderScene` consumer without altering gameplay authority, show actual WebGPU frame presentation in diagnostics and pixel/capture evidence, exercise true WebGL2 fallback, and retain physical GTX1650S Chrome/Firefox normal-app evidence for the same source. Compare the candidate's GPU commands, formats, quality and timing semantics to SM-501 source `2e4d490...`; rerun three-session/eight-scene performance if they change, otherwise record source equivalence. Then verify deployed SW/PWA update and static asset identity plus clean package/extraction and required CI at the exact candidate head. [PROJECT_STATUS_2026-10-18.md](PROJECT_STATUS_2026-10-18.md) has the parallel M6–M8 status. SSGI and forward lighting added by PRs #113–#115 remain optional/off and are not silently part of the initial-release performance budget.

The remaining sections document the **2026-10-03** gate audit at its then-current source. Statements below that `r26` conflicts with `r1` are historical evidence, not today's assertion.

## Historical 2026-10-03 disposition

**BLOCKED — do not promote `Auto`.**

SM-405 functional parity and SM-501 target-hardware performance are complete, but the normal application still has no WebGPU presentation consumer. A successful explicit WebGPU backend selection currently acquires a WebGPU device/resource stack while ordinary game frames are still replayed and presented by the WebGL2 compatibility renderer. The retained physical campaigns deliberately did not claim final normal-game WebGPU canvas/presentation ownership.

A second independent release blocker exists in deployment identity: the live service worker uses `small-machine-web-v1.2.3-r26`, while `DEPLOYMENT_MANIFEST.json`, `DEPLOY.md`, and `README_WEBAPP.md` still advertise `small-machine-web-v1.2.3-r1`. This mismatch must be reconciled in the actual release candidate together with the renderer asset/cache revision.

No physical-GPU run was performed during this review. `AUTO_WEBGPU_ENABLED` remains false.

## Gate reconciliation at 2026-10-03 source (historical)

| SM-505 criterion | Disposition | Evidence |
| --- | --- | --- |
| 1. SM-405 functional parity | PASS | #29 closed by PR #90. GTX 1650 SUPER Windows Chrome/Firefox target-hardware matrix passed 23/23 pages and Gates A-E. The SM-405 report explicitly states normal presentation remains WebGL2 until SM-505. |
| 2. SM-500/501 target performance | PASS for the accepted initial-release core | #31 closed by PR #92. Reconciled source `2e4d490f7af21a4b21a1e8e3e8c392e03968dfc4` passed all eight Chrome scenes and Firefox representative with Medium, native 1920x1080, DPR 1 and GTAO off. See `PERFORMANCE_REPORT_WEBGPU_PRIMARY.md`. |
| 3. No release-blocking renderer defect | **FAIL** | `engine/webgl2_scene_adapter.js` unconditionally consumes captured normal-game RenderScene frames through WebGL2; `engine/backend_runtime.js` reports WebGPU active but `presentationBackend=webgl2`. There is no normal-game WebGPU presentation consumer. |
| 4. Runnable WebGL2 fallback | PASS | Existing WebGL2 compatibility path remains the live presentation path. Current-main hosted WebGL2 root-transform pixel parity is green. |
| 5. Static/PWA cache and asset identity | **FAIL** | `sw.js` is cache revision r26 while deployment manifest/docs still declare r1. A release candidate must atomically bump/reconcile cache identity and include its final renderer assets. |
| 6. Clean package/build/extraction/retest | PASS for current pre-promotion main; must rerun on candidate | Current-main `clean source package + extraction` check passed on 2026-10-03. Any renderer/presentation/cache candidate changes require the exact candidate to rerun this gate. |
| 7. Deterministic/cross-browser correctness | PASS for staged renderer; **not established for promoted normal presentation** | SM-405 and current hosted WebGPU suites are green, but they validate staged/offscreen and dedicated test paths. They do not prove the not-yet-implemented normal application presentation cutover. |
| 8. Evidence sufficient to promote `Auto` | **FAIL** | The promoted behavior does not yet exist and therefore cannot have source-identical physical presentation evidence. |

## Source-identity review after SM-501

The accepted SM-501 reconciliation source is `2e4d490f7af21a4b21a1e8e3e8c392e03968dfc4`. Subsequent work does not invalidate its initial-release core GPU timing result:

- PR #109 repairs SM-500 explicit command-query diagnostic alignment in `engine/webgpu_performance.js`; renderer shaders, quality settings and SM-501 queue-span workload are unchanged.
- PR #110 changes GTAO diagnostic/readback behavior and the campaign harness for SM-601. GTAO is deliberately disabled and excluded from the SM-501 initial-release scope.
- PR #111 is documentation-only.

The benchmark harness is therefore not byte-identical to the measured source, but the accepted Medium/GTAO-off renderer kernels and quality configuration remain the relevant retained performance authority. That is sufficient to preserve the SM-501 result; it is **not** sufficient to certify a normal-game WebGPU presentation path that does not exist at the measured source.

## Missing evidence identified at the 2026-10-03 checkpoint (historical)

Before #50 can close:

1. Implement a bounded normal-game WebGPU presentation consumer for the existing backend-neutral RenderScene boundary, preserving the accepted M0-M5 modules/settings and WebGL2 fallback.
2. Prove the normal application in `Auto` selects and **presents through WebGPU**, rather than only acquiring a WebGPU device while replaying through WebGL2.
3. On the exact candidate source, run physical GTX 1650 SUPER Chrome and Firefox normal-application presentation/fallback acceptance with fresh profiles where practical. Retain adapter identity, screenshots/captures, diagnostics showing `presentationBackend=webgpu`, and explicit fallback evidence.
4. Perform a candidate source/configuration identity audit against the accepted SM-501 GPU command path. If integration changes the measured GPU command stream, quality configuration, resource formats, or queue-span behavior, rerun the full SM-501 three-session/eight-scene physical timing campaign. If those are demonstrably unchanged, retain the existing SM-501 timing dataset and record the equivalence rather than rerunning merely for freshness.
5. Reconcile PWA/static asset identity (service-worker cache revision, deployment manifest/docs and final renderer asset query/cache identity), then rerun clean package/extract/retest and required hosted suites on that exact candidate.

Items 2-3 require new physical target-hardware evidence that cannot be inferred from the retained staged/offscreen record. Under the current no-physical-GPU constraint, SM-505 must stop here.

## Current-main hosted verification

At `19cca285fe7a3ae902626aa2e54c534dff5603ce`, all five current hosted check runs are green:

- source + deterministic regression;
- GLSL + MRT software validation;
- clean source package + extraction;
- WebGL2 root-transform browser pixel parity;
- WebGPU lifecycle/resources/WGSL/representation/lighting/shadow and inherited browser validation.

These checks are admissible non-physical correctness/package evidence. They do not substitute for the missing target-machine normal-presentation evidence.

## Scope exclusions

SM-602 and later SSGI/volumetric fidelity work are not release blockers for this initial WebGPU-primary gate. GTAO remains outside the accepted SM-501 initial-release timing scope. No work on #37 was started by this checkpoint.
