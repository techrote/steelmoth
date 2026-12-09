# Steel Moth documentation index

This directory is the repository source of truth for the WebGPU migration and subsequent lighting-quality programme. **Live task authority** is in [programme tracker #51](https://github.com/techrote/steelmoth/issues/51) and linked individual issues. The [December 9 release ledger](WEBGPU_RELEASE_VALIDATION.md) records the playable ordinary native candidate in Draft PR #126, exact-source evidence, compatibility distinctions and remaining physical/visual/owner gates. Auto presentation remains WebGL2. The [dated October 18 snapshot](PROJECT_STATUS_2026-10-18.md), [overnight engineering checkpoint](SM505_OVERNIGHT_2026-10-30.md) and [October 21 reconciliation](PR_RECONCILIATION_2026-10-21.md) preserve historical source identities, adverse diagnostics and supersession dispositions; their missing native-consumer statements are historical.

## Authority order

When documents conflict, use this order unless an issue explicitly records a newer decision:

1. explicit current user requirements recorded in an issue/decision;
2. accepted ADR/architecture decisions;
3. `MASTER_WEBGPU_PROGRAMME.md`;
4. subsystem specifications/plans;
5. historical/RAG context;
6. implementation notes and speculation.

Do not silently promote a historical suggestion into a requirement.

## Canonical documents

- [`PR_RECONCILIATION_2026-10-21.md`](PR_RECONCILIATION_2026-10-21.md) — exact PR #102 archive preservation, immutable #104–106 study links, adopted versus rejected findings, and explicit supersession/closure dispositions; no new performance acceptance.
- [`PROJECT_STATUS_2026-10-18.md`](PROJECT_STATUS_2026-10-18.md) — dated main/issue/PR reconciliation, accepted evidence boundaries, remaining dependencies and release blockers.
- [`RAG_REFERENCE_STEELMOTH.md`](RAG_REFERENCE_STEELMOTH.md) — reconciled prior-development context, known baseline history, provenance and unresolved facts.
- [`BASELINE_V123_AUDIT.md`](BASELINE_V123_AUDIT.md) — SM-004 source-level classification of the imported v1.2.3 renderer contracts and migration implications.
- [`MASTER_WEBGPU_PROGRAMME.md`](MASTER_WEBGPU_PROGRAMME.md) — programme goals, M0–M8 decomposition, task codes and release gates.
- [`WEBGPU_ARCHITECTURE.md`](WEBGPU_ARCHITECTURE.md) — backend boundaries, scene representation, G-buffer, pseudo-depth ownership, clustering/DSO/Dark Bloom architecture.
- [`RENDER_SCENE_DESCRIPTION.md`](RENDER_SCENE_DESCRIPTION.md) — implemented SM-100 RenderScene schemas and WebGL2 compatibility boundary, reconciled to SM-101 root authority.
- [`ROOT_FOOT_CONVENTION.md`](ROOT_FOOT_CONVENTION.md) — SM-101 canonical sprite root/foot/placement API, compatibility rules, editor/shadow/backend integration and downstream contract.
- [`WEBGPU_DEVICE_LIFECYCLE.md`](WEBGPU_DEVICE_LIFECYCLE.md) — SM-102 adapter/device/context lifecycle, staged backend selection, diagnostics, loss/error handling and WebGL2 fallback contract.
- [`WEBGPU_RESOURCE_INFRASTRUCTURE.md`](WEBGPU_RESOURCE_INFRASTRUCTURE.md) — SM-103 persistent resource registry, bounded upload arenas, explicit frame graph, pipeline cache, invalidation and diagnostics contract.
- [`WEBGPU_PERFORMANCE_INSTRUMENTATION_SM500.md`](WEBGPU_PERFORMANCE_INSTRUMENTATION_SM500.md) — SM-500 optional pass-level timestamp-query instrumentation, separate CPU phases, workload/memory accounting, bounded JSON distributions and benchmark evidence boundaries.
- [`SM500_TIMING_BOUNDARY.md`](SM500_TIMING_BOUNDARY.md) — historical queue spans, explicit command coverage, host/readback latency and aligned query resolution.
- [`SM505_NORMAL_PRESENTATION_BENCHMARK.md`](SM505_NORMAL_PRESENTATION_BENCHMARK.md) — actual-index eight-scene timing tooling, exact-source visual qualification gate, watchdog/provenance, null uncovered command timings and explicit measurement limits; no physical timing acceptance yet.
- [`SM505_OPAQUE_VISIBILITY.md`](SM505_OPAQUE_VISIBILITY.md) — candidate per-light opaque visibility consumption, bounded direct accumulation, single ambient/AO resolve, shared light-buffer queue ordering and outstanding native/performance qualification.
- [`SM505_NATIVE_UNITS.md`](SM505_NATIVE_UNITS.md) — internal material/depth/trace/DSO/cluster coordinate consistency, retained mixed-unit failures and evidence boundaries; WebGL2 visual parity is not the acceptance criterion.
- [`SM505_FRAME_COMPLETION.md`](SM505_FRAME_COMPLETION.md) — bounded in-flight/latest-scene scheduling, completed-command counters, host completion wait semantics and unresolved hosted context-loss attribution.
- [`SM505_LIFECYCLE_PROBE.md`](SM505_LIFECYCLE_PROBE.md) — bounded actual-presenter lifecycle diagnostic, source-matched capture custody, deliberate fallback/loss controls and limits on acceptance claims.
- [`WEBGPU_GTAO_SM600.md`](WEBGPU_GTAO_SM600.md) — bounded half-resolution horizon/reconstruction contract and strongest-occluder Material-AO composition.
- [`GTAO_REFERENCE_POLICY.md`](GTAO_REFERENCE_POLICY.md) — authoritative binary32 reconstruction cutoff and exact nearest-raw fallback policy.
- [`WEBGPU_GTAO_SM601.md`](WEBGPU_GTAO_SM601.md) — quality/history rejection semantics, adopted bounded readback integration and physical acceptance gate.
- [`SM601_MEASURED_ADOPTION.md`](SM601_MEASURED_ADOPTION.md) — source-separated target measurements, adopted scheduling/counter production path, completed arithmetic rejection, attribution limits and final SM-601 acceptance disposition (#36 complete; SM-602 dependency-ready).
- [`WEBGPU_SSGI_SM602.md`](WEBGPU_SSGI_SM602.md) — bounded quarter-resolution diffuse prototype, shared depth/history validity, linear colour/feedback boundary and executable verification.
- [`WEBGPU_SSGI_SM603.md`](WEBGPU_SSGI_SM603.md) — bounded donor-set history rejection, canonical ambient integration, optional tiers and physical characterization protocol.
- [`SM602_PROTOTYPE_REPORT.md`](SM602_PROTOTYPE_REPORT.md) — exact-source native correctness/captures, initial GTX 1650 SUPER timestamps and prototype evidence limits.
- [`SM603_STABILIZATION_REPORT.md`](SM603_STABILIZATION_REPORT.md) — three-process paired GTX tier/scene costs, source-matched Firefox correctness, donor-set/ambient evidence and optional/off enablement decision.
- [`WEBGPU_API_VALIDATION.md`](WEBGPU_API_VALIDATION.md) — SM-104 executable WGSL/pipeline/resource/failure-path inventory, report schemas and evidence boundaries.
- [`WEBGPU_GBUFFER_SM200.md`](WEBGPU_GBUFFER_SM200.md) — SM-200 production Material-v2 G-buffer formats, atlas semantics, deterministic clears/readbacks and material/object-ID debug contract; its depth-disabled class is retained as a compatibility/control path.
- [`PSEUDO_DEPTH_MODEL.md`](PSEUDO_DEPTH_MODEL.md) — SM-201 accepted light-independent fragment ownership projection, units/ranges/layers, numeric vectors and rejected alternatives, now mechanically adopted by SM-202.
- [`WEBGPU_OWNERSHIP_SM202.md`](WEBGPU_OWNERSHIP_SM202.md) — SM-202 production per-pixel fragment-depth/object-ID ownership, alpha cutout, layer/bias, readback/debug and eight-angle/perturbation validation contract.
- [`WEBGPU_DEPTH_HIERARCHY_SM203.md`](WEBGPU_DEPTH_HIERARCHY_SM203.md) — SM-203 single reusable `rg32float` occupied min/max pseudo-depth hierarchy, odd-edge reduction, lifecycle/invalidation, sampling and debug/readback contract.
- [`WEBGPU_LIGHTING_SM204.md`](WEBGPU_LIGHTING_SM204.md) — SM-204 single canonical GPU light buffer, restrained v1.2.3 deferred GGX parity, diagnostic preset and real-WebGPU five-control/eight-angle validation contract.
- [`WEBGPU_LOCAL_SHADOWS_SM205.md`](WEBGPU_LOCAL_SHADOWS_SM205.md) — SM-205 bounded local Material-v2 height self-shadow and half-resolution/depth-aware contact-shadow parity, debug/readback, disable semantics and timing-evidence boundary.
- [`WEBGPU_VALIDATION_PLAN.md`](WEBGPU_VALIDATION_PLAN.md) — API, WGSL, readback, visual, editor, browser and hardware testing.
- [`CI_AND_VERIFICATION.md`](CI_AND_VERIFICATION.md) — stable local/CI entrypoints, failure-report schema, package extraction gate, and evidence boundaries.
- [`LIGHTING_FIDELITY_ROADMAP.md`](LIGHTING_FIDELITY_ROADMAP.md) — post-migration lighting/material/indirect-light development sequence.
- [`WEBGPU_VOLUMETRIC_SM700.md`](WEBGPU_VOLUMETRIC_SM700.md) — disabled-only SM-700 non-temporal CPU visibility/reference oracle, test boundaries and future production/hardware gates; issue #39 remains open.
- [`COLOUR_PIPELINE.md`](COLOUR_PIPELINE.md) — canonical WebGPU source/linear-HDR/display colour-space contract and numeric fixtures.
- [`DEPENDENCY_AND_CONCURRENCY.md`](DEPENDENCY_AND_CONCURRENCY.md) — dependency graph, serialization points and safe parallel lanes.
- [`RESEARCH_AND_DECISIONS.md`](RESEARCH_AND_DECISIONS.md) — external research findings, assumptions, ADR-style decisions and unresolved questions.
- [`ISSUE_MAP.md`](ISSUE_MAP.md) — canonical task-code → GitHub issue-number map. Task codes/dependency docs define order; issue-number order does not.
- [`ISSUE_SET_REVIEW_2026-09-16.md`](ISSUE_SET_REVIEW_2026-09-16.md) — two independent issue-set reviews, defects found, and corrections applied.
- [`EXECUTION_LEDGER.md`](EXECUTION_LEDGER.md) — durable record of planning/reconciliation stages, blockers and implementation checkpoints.

- **WEBGL2_BASELINE_PERFORMANCE.md** — measured SM-003 GTX 1650 Super compatibility-renderer baseline, methodology and evidence boundary.

- [`PHYSICAL_CAMPAIGN_CHECKPOINT_2026-10-03.md`](PHYSICAL_CAMPAIGN_CHECKPOINT_2026-10-03.md) — historical GTX 1650 SUPER rest checkpoint; current disposition is in `SM601_MEASURED_ADOPTION.md`.

## Repository-native workflow artifacts

- `AGENTS.md` — autonomous implementation/verification contract.
- `.github/workflows/verification.yml` — hosted source/regression, required real-WebGPU WGSL/pipeline/resource/G-buffer/ownership/depth-hierarchy/lighting/local-shadow validation, WebGL2 pixel parity, GLSL/MRT software, and clean-package verification.
- `tools/run_checks.py` — stable cross-platform verification runner and failure-report contract.
- `tools/validate_clean_package.py` — fresh ZIP/extraction/integrity validation.
- `.github/PULL_REQUEST_TEMPLATE.md` — evidence-oriented implementation PR contract.
- `.github/ISSUE_TEMPLATE/autonomous-implementation.md` — future task template matching programme structure.
- GitHub issue **#51** — top-level execution tracker/checklist.

## Status vocabulary

Use these words consistently:

- **Requirement** — externally imposed product/engineering constraint.
- **Decision** — architecture/product choice adopted by this repository.
- **Target** — desired acceptance/performance value; not yet a measurement.
- **Measured** — reproduced empirical value with environment/method.
- **Research finding** — sourced fact about APIs/hardware/algorithms.
- **Assumption** — working premise requiring validation.
- **Blocked** — cannot proceed safely without a named dependency/input.
- **Deferred** — intentionally postponed and not a blocker for current milestone.

## SM-505 release-gate status

- [`SM505_OVERNIGHT_2026-10-30.md`](SM505_OVERNIGHT_2026-10-30.md) — provenance-preserving presenter integration, native light/upload/lifecycle/ownership/order repairs, actual GTX 1650 SUPER stage captures, established canonical-post blackout, and blocked qualification matrix.
- [`SM505_BACKGROUND_RECEIVER.md`](SM505_BACKGROUND_RECEIVER.md) — material-only background receiving, unchanged ownership, and the user-requested broad, visible development inspection preset; separate native engineering controls.
- [`WEBGPU_RELEASE_VALIDATION.md`](WEBGPU_RELEASE_VALIDATION.md) — open final-promotion gate: SM-405 and SM-501 staged evidence accepted; explicit normal-game presenter implemented as a candidate, visual gate failed, full exact-candidate physical acceptance missing. Combined candidate source-cache identity is r30/sm505-7; deployed/PWA acceptance remains unverified.
- [`PERFORMANCE_REPORT_WEBGPU_PRIMARY.md`](PERFORMANCE_REPORT_WEBGPU_PRIMARY.md) — accepted GTX 1650 SUPER Medium/GTAO-off timing reconciliation and source-identity boundary.
- [`RENDERER_MEMORY_REPORT_WEBGPU_PRIMARY.md`](RENDERER_MEMORY_REPORT_WEBGPU_PRIMARY.md) — accepted renderer-owned descriptor accounting and evidence boundary.

## SM-702 forward lighting

- [`WEBGPU_FORWARD_LIGHTING_SM702.md`](WEBGPU_FORWARD_LIGHTING_SM702.md) — optional fresh canonical inputs, explicit transparent material policy, depth guards, staged composition and native mixed-forward measurement boundary.
- [`SM702_FORWARD_LIGHTING_REPORT.md`](SM702_FORWARD_LIGHTING_REPORT.md) — source-matched GTX mixed-forward correctness, paired timing, descriptor accounting and retained acceptance views; advanced defaults remain off.

## Implementation history and architectural contracts

The paragraphs below trace foundational implementation decisions; they are not a current milestone checklist. For the completed M0–M6 and remaining M5/M7/M8 work, use [PROJECT_STATUS_2026-10-18.md](PROJECT_STATUS_2026-10-18.md).

The repository is no longer source-blocked. SM-000 imported and provenance-verified the authoritative v1.2.3 WebGL2/Material-v2 baseline. SM-001/002 established the visual fixture corpus and deterministic capture/diagnostics harness; SM-004 audited the imported implementation, and SM-005 established repository-native automated verification.

The SM-004 reconciliation remains important: WebGL2 G2.R is local Material-v2 height rather than final fragment ownership depth. Historical root/foot calculations were distributed among static, dynamic, foreground, editor and shadow paths.

SM-100 introduced the first backend-neutral renderer boundary through typed RenderScene records and WebGL2 compatibility replay. SM-101 supplies the shared `steelmoth-render-transform/v1` authority consumed by active Material-v2 roots, editor placement/hit geometry, shadow profile helpers and RenderScene roots while preserving accepted v1.2.3 placement.

SM-102 adds the production WebGPU platform lifecycle boundary without claiming a WebGPU game renderer already exists. Explicit migration selection can acquire/inventory an adapter and device, negotiate exposed optional features, configure/reconfigure a dedicated WebGPU context, collect asynchronous errors/loss diagnostics, and fall back safely. Normal `Auto` remains WebGL2 and does not request an adapter until SM-505 authorizes promotion. During this device-only stage a successful explicit WebGPU selection still presents the game through the accepted WebGL2 compatibility renderer.

SM-103 layers deterministic persistent GPU ownership on that lifecycle: named texture/buffer definitions survive ordinary frames, only surface-dependent resources rebuild on resize, backend reset rebuilds definitions on the replacement device, static uploads and bounded dynamic arenas are separate, pass order is explicit, and pipeline/resource diagnostics are inspectable.

SM-104 makes that WebGPU platform independently falsifiable. The production validation inventory compiles WGSL with compilation-info collection, creates and executes real render/compute pipelines under validation scopes, creates core/fallback descriptors, exercises `copyExternalImageToTexture`, validates optional-feature absence, deliberately captures an invalid descriptor, and forces both initialization failure and device loss back to WebGL2 without mutating gameplay-authoritative sentinel state.

SM-200 is the first production WebGPU representation pass on that infrastructure. It adds the explicit Material-v2 G0/G1/G2/Object-ID/Depth attachment set, coordinate-identical nearest-sampled atlas upload, alpha-cutout material submission for static/dynamic/foreground RenderScene records, deterministic per-frame clears, executable debug views and required real-WebGPU fixture readbacks. The original SM-200 class remains a depth-disabled material/control path for A/B validation.

SM-201 resolves the ownership-depth research question. The accepted `steelmoth-pseudo-depth/v1` model reconstructs pseudo-ground ownership as `fragmentScreenY + worldZ`, combines it with explicit layer/bias lanes, and maps the resulting visibility key monotonically into 0..1 WebGPU depth. Numeric vectors and box/bin prototypes pin vertical-face cancellation, static/dynamic parity, foreground separation, alpha cutout, subpixel stability, rotation/flip semantics and light-angle independence.

SM-202 mechanically adopts that model in the staged production WebGPU ownership pass. Covered Material-v2 fragments now write canonical `depth32float` plus the stable object ID under `depthCompare: less`; alpha-cutout pixels own neither. Static and dynamic share one depth lane, foreground retains its explicit lane, and explicit fine bias is data-driven. Real-WebGPU CI reads depth/object-ID buffers for two-bin overlap, reversed submission order, transparent holes, the eight light angles and ±0.25/0.5/1-pixel perturbations. Object-ID and depth debug views are executable. Normal game presentation still remains WebGL2 pending later full-frame/backend-promotion gates.

SM-203 derives the sole reusable pseudo-depth hierarchy from those SM-202 depth/object-ID targets. Native level 0 maps occupied pixels to `(depth,depth)` and empty pixels to `(1,0)`; successive `rg32float` levels conservatively reduce occupied nearest/farthest depth with ceil-halved dimensions through 1x1. Persistent levels expose shared sampling/debug/readback APIs and reject stale use after room, resize or device invalidation. Later DSO, GTAO, SSGI and volumetric work must reuse this hierarchy rather than create competing ownership-depth pyramids.

SM-204 adds one persistent canonical light buffer for all staged opaque WebGPU direct lighting and ports the restrained v1.2.3 Material-v2 GGX/Schlick/Smith response. Point/omni and player-cone records share the same upload and pseudo-world axis convention, while material AO remains ambient-only and emissive remains a material contribution. Diffuse/specular/final/light-count debug outputs and real-WebGPU five-control/eight-angle numeric parity evidence are part of the contract.

SM-205 adds bounded local Material-v2 height visibility without changing the ownership-depth or light contracts. Full-resolution self visibility preserves the 0/8/12/16/28 sample tiers and selected-light cap; raw contact visibility remains half resolution with 0/4/8/12 samples and a short 4–36 logical-pixel range, then reconstructs to full resolution through the retained 3×3 local-height-aware filter. The pass deliberately does not substitute SM-203 ownership depth for G2 local height because those representations have different semantics. Self/contact debug views are independent, disabled passes clear fully visible, and final bounded multi-shadow composition remains owned by SM-307. Initial timing records CPU submit/wait wall time explicitly and makes no GPU-timing claim.

SM-500 layers optional measurement on the stable SM-102/103 platform without altering render output. It records pass-level GPU timestamps only when `timestamp-query` is negotiated, keeps CPU scene preparation/encoding in distinct fields, exports workload and renderer-owned texture/buffer/history estimates, and uses a bounded asynchronous readback ring. Unsupported adapters retain full non-query diagnostics with explicit null GPU times. SM-501 subsequently accepted staged Medium/GTAO-off physical target performance; this remains distinct from the outstanding SM-505 normal-game presentation release gate.

The root/foot authority, per-pixel ownership representation, shared depth hierarchy, canonical opaque light representation and local self/contact visibility are therefore implemented prerequisites for later shadow and clustering/DSO work. Downstream systems must consume the resolved ownership/depth/light contracts rather than treating G2.R local height as ownership depth or inventing independent light conventions.

Historical context in `RAG_REFERENCE_STEELMOTH.md` remains useful for intent and provenance, but source-level implementation claims should defer to the imported code, its validation records, the SM-004 audit, implemented subsystem contracts, and current verification reports.

- [Native WebGPU Renaissance 001](NATIVE_WEBGPU_RENAISSANCE_001.md) — cumulative Draft/HOLD candidate, ordinary-game evidence and remaining admission gates.

- [Native matched GPU benchmark](NATIVE_WEBGPU_MATCHED_BENCHMARK.md): exact ordinary-scene command timing, output identity and explicit software/physical boundaries.
