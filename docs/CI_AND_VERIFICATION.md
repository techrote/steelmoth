# CI and verification

Steel Moth uses one stable cross-platform verification runner plus focused package, GLSL and bounded browser jobs. The goal is to automate repository/source correctness without pretending hosted software rendering or hosted WebGPU exposure is target-hardware evidence.

## Local entrypoints

Install Python validation dependencies:

```text
python -m pip install -r tools/requirements-ci.txt
```

Node.js is required for JavaScript syntax/contract checks. Node 24 is the CI reference version.

Run the normal source + deterministic regression gate:

```text
python tools/run_checks.py
```

Equivalent explicit form:

```text
python tools/run_checks.py --group source --group regression
```

Write the same machine-readable report used by CI:

```text
python tools/run_checks.py --group source --group regression --report artifacts/core-checks.json
```

Run the Mesa/EGL GLSL + framebuffer gate when local EGL/OpenGL ES libraries are available:

```text
python tools/run_checks.py --group glsl --report artifacts/glsl-checks.json
```

On Linux CI this runs with `EGL_PLATFORM=surfaceless` and `LIBGL_ALWAYS_SOFTWARE=1`. Passing proves shader compile/link and framebuffer-format correctness in the tested Mesa software environment only. It is not GTX 1650 Super performance or browser-hardware evidence.

Validate a clean source ZIP/extraction:

```text
python tools/validate_clean_package.py --report artifacts/clean-package.json
```

The inherited v1.2.3 `SHA256SUMS.txt` remains provenance for the original release, but migration work intentionally changes runtime code. Clean-package validation therefore re-verifies only the imported immutable content subset—generated assets, game data, icons, the launcher and minimal static-host files—against historical hashes. Evolving engine/webapp/backend modules, manifests, documentation and tooling are validated by current source/regression/GLSL/package gates instead of being required to remain byte-identical to v1.2.3.

The package source walker also fails closed if an included directory cannot be traversed (for example, due to permission denial). Python's permissive recursive glob can silently omit inaccessible subtrees; an incomplete ZIP is not valid release evidence. Excluded paths are pruned before traversal, and the unreadable-directory case is covered by deterministic collection and end-to-end archive-refusal tests in `tools/test_clean_package_sources.py`. As with the other filesystem preflights, this is a source-tree integrity check, not a claim of atomic protection against concurrent filesystem mutation.

### SM-101 browser pixel-parity gate

When Chrome/Chromium is available, run:

```text
python tools/validate_render_transform_browser.py \
  --report artifacts/render-transform-browser.json \
  --out artifacts/render-transform-browser
```

This gate captures two representative deterministic fixtures (`box-pair` at 45° and `dense-mixed` at 225°) twice in each of two modes from the same checkout:

- **baseline-sm100** — test-only recreation of the immediately-pre-SM-101 SM-100 renderer boundary;
- **shared-sm101** — normal shared-transform integration.

For each case it requires both the canvas PNG SHA-256 and the headless-browser viewport screenshot SHA-256 to be deterministic and byte-identical before versus after SM-101. The test-only baseline mode is accepted only when `renderTest=1`; normal gameplay cannot select it. CI uploads the report and both sets of capture evidence.

This is strong before/after visual-regression evidence for the root/foot refactor in one controlled browser environment. It is **not** evidence of target-GPU timing, broad browser compatibility, or final human visual approval.

### SM-101 capture-failure forensics

When a Chrome/CDP fixture capture fails, `tools/capture_render_fixture.py` writes a bounded
`failure-diagnostics.json` next to the existing `chrome.log` for that repetition.
The JSON records the failure phase, number of readiness probes, the last observed
document readiness/body/harness-result state, bounded test-only harness stages
(fixture fetch, game readiness, RenderScene bridge promise, state application,
settle frames and result readback), and game/bridge presence indicators. A
missing harness object distinguishes a bootstrap failure from a stalled harness.
The game-readiness stage requires **both** a constructed `window.game` and the
explicit `document.body.dataset.ready=1` signal. If the latter never arrives by
the existing 15-second inner deadline, the harness fails before applying the
fixture; merely constructing the game is not evidence of initialization.
The artifact also records elapsed time, browser exit code and
a bounded Chrome stderr tail. The existing CI artifact upload includes these files
even when the parity job fails. This is diagnostic instrumentation only: it does
not add automatic retries, extend the 60-second capture timeout, weaken the
canvas/viewport byte-equality gate or diagnose a browser timeout as harmless.
The no-browser unit contract runs under `tools/run_checks.py` via
`tools/test_render_capture_failure.py`; the Node VM stage contract runs as
`tools/test_render_harness_stages.js`. Any source-specific parity timeout
remains a failed qualification until reproduced or successfully rerun against
the exact published candidate.

### SM-102 WebGPU lifecycle gate

The normal source/regression runner includes:

```text
node tools/validate_webgpu_lifecycle.js
python tools/validate_webgpu_contract.py
```

The deterministic JavaScript test uses fake adapter/device/context objects to exercise success and failure paths that cannot be induced reliably on hosted physical hardware: capability inventory, optional-feature negotiation, validation scopes, configure/reconfigure, uncaptured errors, device loss, deliberate initialization failure and fallback. It also asserts that `Auto` does not request a WebGPU adapter before SM-505.

When Chrome/Chromium is available, run the browser smoke:

```text
python tools/validate_webgpu_browser.py --report artifacts/webgpu-browser-smoke.json
```

The smoke loads the actual browser API entrypoint, asserts the staged `Auto → WebGL2` policy, exercises deliberate failure handling and, when `navigator.gpu` plus a usable adapter are exposed, performs real device/context configure + resize/reconfigure. A non-required local run may legitimately expose no usable WebGPU adapter; that absence is recorded rather than converted into a fabricated hardware claim.

### SM-103 WebGPU resource/frame infrastructure gate

The normal source/regression runner additionally includes:

```text
node tools/validate_webgpu_resources.js
python tools/validate_webgpu_resources_contract.py
```

The deterministic fake-device test verifies that named persistent resources survive ordinary frames, only resize-dependent textures rebuild on surface resize, all definitions rebuild on device reset, static and dynamic upload paths remain separate and bounded, dynamic arenas reuse one buffer across frames, frame-graph dependencies compile in stable order, missing/cyclic dependencies fail, every pass and pipeline creation uses validation error scopes, pipeline keys reuse cached objects, and diagnostics report dimensions/formats/estimated bytes/rebuild counts.

When Chrome/Chromium is available, run:

```text
python tools/validate_webgpu_resources_browser.py \
  --report artifacts/webgpu-resource-browser-smoke.json
```

If the browser exposes a usable WebGPU adapter, this smoke creates actual GPU textures/buffers, performs queue uploads, submits command buffers through scoped frame-graph passes, executes three frames, and performs two manager/registry resizes while asserting selective resource rebuilding. A non-required environment may record unavailable WebGPU explicitly.

### SM-104 WGSL/pipeline/resource/failure-path gate

The normal source/regression runner includes the deterministic validation-suite tests:

```text
node tools/validate_webgpu_validation.js
python tools/validate_webgpu_validation_contract.py
```

The Node test uses a fake device to prove the inventory/report contract, compiler-warning retention, core/fallback resource registration, atlas-copy path, pipeline submission path and deliberate validation capture. It then injects a WGSL compilation error and a pipeline validation error and requires both to fail with the registered shader/pipeline label in the exception/report context.

The real browser gate is:

```text
python tools/validate_webgpu_validation_browser.py \
  --require-webgpu \
  --report artifacts/webgpu-validation-browser.json
```

Unlike the earlier lifecycle/resource smoke commands, CI runs this with `--require-webgpu`. Losing real WebGPU execution fails the API-validation job rather than silently reducing it to fake-device coverage.

The SM-104 browser gate compiles registered WGSL, collects compilation information, creates actual render/compute pipelines under validation scopes, submits representative commands, creates registered resource descriptors, exercises resize, performs a real atlas upload, validates optional-feature absence, deliberately captures a validation error, and forces initialization/device-loss fallback without changing gameplay-authoritative sentinel state.

The report schema and precise evidence boundary are documented in `WEBGPU_API_VALIDATION.md`. Firefox remains explicitly unexecuted in this hosted Chromium lane; target Firefox execution belongs to SM-405.

### SM-200 Material-v2 G-buffer/readback gate

The normal source/regression runner adds:

```text
node tools/validate_webgpu_gbuffer.js
python tools/validate_webgpu_gbuffer_contract.py
```

The required real-WebGPU browser gate is:

```text
python tools/validate_webgpu_gbuffer_browser.py \
  --require-webgpu \
  --report artifacts/webgpu-gbuffer-browser.json
```

This uses the production `engine/webgpu_gbuffer.js` WGSL, attachment formats and resource descriptors. It uploads the coordinate-identical Material-v2 atlases and performs GPU readback checks for a flat control, crate/box, barrel/cylinder and a representative mixed-metal prop. It also verifies static/dynamic/foreground material parity, alpha cutout, deletion-to-clear behaviour, adjacent-atlas isolation, stable object IDs and execution of all registered G-buffer debug views.

The production SM-200 attachment contract is documented in `WEBGPU_GBUFFER_SM200.md`. Its original class deliberately remains a depth-disabled material/control path. SM-201 subsequently accepted the ownership projection and SM-202 layers production hardware ownership on top without changing these material semantics.

### SM-201/SM-202 pseudo-depth and ownership gate

The deterministic reference/model checks are:

```text
node tools/validate_pseudo_depth.js
python tools/validate_pseudo_depth_contract.py
node tools/validate_webgpu_ownership.js
python tools/validate_webgpu_ownership_contract.py
```

The required real-WebGPU ownership gate is:

```text
python tools/validate_webgpu_ownership_browser.py \
  --require-webgpu \
  --report artifacts/webgpu-ownership-browser.json
```

This gate executes `engine/webgpu_ownership.js`, which mechanically adopts the accepted `steelmoth-pseudo-depth/v1` constants and formula. It reads back `depth32float` and `r32uint` object ownership from the production pass and requires:

- per-pixel two-object overlap ownership rather than whole-quad painter order;
- identical ownership when the two overlapping draws are reversed;
- exposed rear pixels and transparent front holes resolving correctly;
- numeric GPU depth matching the SM-201 CPU reference;
- static/dynamic depth parity and only the documented foreground lane advantage;
- explicit layer/fine-bias behaviour;
- object-ID/depth invariance across the eight diagnostic light angles;
- stable owner identity for ±0.25, ±0.5 and ±1 logical-pixel object perturbations;
- deterministic clear after deletion/empty submission;
- executable object-ID and depth debug modes.

The exact production contract is `WEBGPU_OWNERSHIP_SM202.md`. The inherited SM-101 WebGL2 pixel-parity job remains the non-overlap compatibility control: SM-202 does not change normal WebGL2 presentation.

SM-002's `render-tests/fixtures/harness-smoke.json` remains an intentional auxiliary harness fixture. The SM-001 corpus manifest remains authority for its 16 regression fixtures.

## CI workflow

`.github/workflows/verification.yml` runs on pull requests, pushes to `main`, and manual dispatch. It has five independent jobs:

1. **source + deterministic regression** — Python compile, Node syntax, planning, SM-100 Render Scene, SM-101 RenderTransform, SM-102 lifecycle, SM-103 resource/frame infrastructure, SM-104 validation, SM-200 G-buffer, SM-201 pseudo-depth and SM-202 ownership contracts, fixture/harness, webapp, renderer, Material-v2, ghost-material, visual-material and inherited coherence regressions;
2. **WebGPU lifecycle + resources + WGSL + G-buffer + ownership validation** — real headless Chrome lifecycle/fallback and resource smoke, required-real-WebGPU SM-104 validation, SM-200 production G-buffer rendering/readback, then SM-202 fragment-depth/object-ID ownership readback with eight-angle and perturbation checks;
3. **WebGL2 root-transform browser pixel parity** — real headless Chrome/Chromium before/after captures for representative SM-101 fixtures, retained as the WebGL2 compatibility/non-overlap control;
4. **GLSL + MRT software validation** — production WebGL2 GLSL compile/link plus float-MRT and RGBA8 fallback framebuffer validation under Mesa/EGL software rendering;
5. **clean source package + extraction** — fresh archive/extraction and path/integrity validation including current RenderScene/RenderTransform/WebGPU lifecycle/resource/API-validation/G-buffer/pseudo-depth/ownership contracts.

Each job writes structured evidence under `artifacts/` and uploads it even when an earlier validation step fails where possible.

## Failure diagnostics contract

`tools/run_checks.py` records stable check name/group, exact command, exit code, duration, captured stdout and captured stderr. Its non-mutating deliberate failure probe is:

```text
python tools/run_checks.py --self-test-failure --report artifacts/failure-probe.json
```

The probe launches a child command that exits 17 and verifies both output streams plus the return code are retained. CI runs it after the core gate, including on failed runs.

## What CI does not prove

Hosted CI must not be used as evidence for:

- GTX 1650 Super GPU time, utilization, memory behaviour, feature inventory or driver support;
- 1080p/60 target-hardware performance acceptance;
- human final screenshot/art-direction approval;
- Chrome/Firefox hardware WebGPU support on the target machine;
- spontaneous device-loss behaviour on a physical target adapter;
- authoritative moving-light visual quality.

The SM-101 Chrome pixel-parity job proves same-environment before/after WebGL2 image equality only. SM-102 proves staged lifecycle/fallback behavior. SM-103 proves resource/frame infrastructure on the exposed hosted adapter. SM-104 proves registered API/WGSL/pipeline/failure paths. SM-200 proves Material-v2 G-buffer layouts/readback semantics. SM-201/202 prove the accepted pseudo-depth formula and tested per-pixel ownership/object-ID representation on the hosted real-WebGPU adapter. None of those hosted results are target-GPU performance, Firefox acceptance, complete deferred-lighting parity, DSO visual quality, or human visual approval.

The production WGSL inventory is a growing gate. Every issue that adds shaders, formats, layouts, atlas classes or passes must add corresponding source and real-browser validation rather than treating earlier milestones as frozen one-time checkpoints.

## SM-700 reference-only oracle gate

The source and extracted-package runners validate `engine/webgpu_volumetrics.js` with `tools/validate_webgpu_volumetrics.js`. This disabled CPU reference is not an integrated WebGPU pass, GPU timing or visual acceptance. Issue #39 remains open; see `WEBGPU_VOLUMETRIC_SM700.md` for required production follow-up.

## Extending the gate

SM-505 adds deterministic normal-presenter routing, canonical native light units,
external-image usage/validation scopes, asynchronous cancellation, exclusive
opaque/forward ownership, stage ordering, sampling and watchdog refusal tests to
the native source runner and clean extraction. The hosted normal-game browser
gate retains visible WebGPU and fallback/failure captures and browser logs.
These checks do not waive the [known native post visual failure](SM505_OVERNIGHT_2026-10-30.md).
`tools/diagnose_sm505_presentation.py` retains normal `index.html` stage readbacks;
`tools/sm505_physical_guard.py` must wrap physical use to provide serial execution,
telemetry and deadlines. Diagnostic completion is not physical acceptance or a
GPU performance measurement. Never count the tooling tests' explicitly marked
mock transport artifacts as gameplay screenshots.

The b5 hosted browser failure exposed shared-image/context loss; the underlying
cause remains unknown. First-failure snapshots now preserve the initial renderer,
presenter and device state before fallback replaces that state. The presenter
also bounds work to one in-flight GPU frame plus one latest pending scene and
counts completion only after the queue promise succeeds. These are evidence and
boundedness improvements, not a proven fix for the hosted failure. A fresh
exact-head CI run remains required; its result must be recorded independently
from native hardware diagnostics and from the original failed attempt.

The [normal-presentation benchmark contract](SM505_NORMAL_PRESENTATION_BENCHMARK.md)
adds JavaScript syntax, mocked normal-path scheduling and Python source/
qualification/watchdog/report mutation checks to the source runner and clean
extraction. `python tools/benchmark_sm505_normal.py --plan --campaign` is CPU-only.
Actual timing refuses execution until exact-source normal presentation and visual
correctness explicitly pass, with hash-valid evidence and an active owned physical
watchdog. CI never launches that target campaign or generates qualification from
diagnostic success. The total-only observer leaves uncovered command GPU time
null and records per-pass, pure-encoding and residency limitations explicitly.

SM-602 adds `node tools/validate_webgpu_ssgi.js` to the normal runner and
`python tools/validate_webgpu_ssgi_browser.py` to the required WebGPU job. The
browser runner fails when WebGPU is unavailable, reads production diffuse and
history/rejection buffers, validates neutral disable/composition, and saves
labelled fixture captures. The clean-package gate includes the SSGI module,
fixture, validators and canonical contract. Optional timestamp measurements
are prototype evidence with explicit coverage, never hosted target acceptance.

Future issues should add deterministic checks to `tools/run_checks.py` when fast and repository-native. Retained historical regression scripts must validate retained contracts rather than obsolete intermediate version strings. Browser/hardware tests should remain separate jobs when their environment/evidence semantics differ from source correctness.

SM-603 retains the inherited SSGI checks and adds the deterministic stabilization
oracle plus required `tools/validate_sm603_ssgi_browser.py` production readbacks
to the same WebGPU job. The frozen test-only SM-602 source makes partial donor
deletion and canonical ambient integration reproducible before/after tests.
`tools/run_sm603_target_campaign.py` and its strict report validator handle
physical target characterization separately; hosted software correctness cannot
substitute for those native three-process datasets or Firefox spot-check.

## SM-702 mixed forward gate

The normal source gate includes forward/material/fixture CPU contracts and
strict report-provenance mutation tests. Clean extraction repeats these tests
and requires all baseline modules, runners and canonical contract. The WebGPU
browser job executes the production mixed-forward readback page. Hosted software
renderer success is correctness evidence only. Native paired process campaigns,
source/hash retention and the exact timing exclusions are specified in
[SM-702](WEBGPU_FORWARD_LIGHTING_SM702.md). The retained native results and
performance limitations are in [the measured report](SM702_FORWARD_LIGHTING_REPORT.md).

## SM-303 browser timeout evidence (2026-11-05)

The standalone `sm303-dso.yml` WebGPU hard-mask job retains its unchanged 220-second
readiness deadline and exact GPU/CPU mask acceptance. On failure,
`artifacts/webgpu-dso-browser.json` now includes `failureDiagnostics`:
CDP-target/readiness poll counts, elapsed time, failure phase, last document/DOM
readiness, last explicit in-page stage (adapter/device/module imports/GPU readback),
bounded Chrome runtime exception/console events, and process exit state.
Chrome stderr is spooled into a temporary binary file instead of an unread
subprocess pipe: verbose browser/driver diagnostics cannot fill pipe capacity
and suspend the GPU smoke process. After the browser terminates, only the
last 6,000 bytes are decoded with replacement and attached to failed reports.
The no-GPU regression starts a child producing 1 MiB of stderr, verifies it
completes without concurrent draining, and checks the bounded/invalid-UTF-8
failure-tail contract. This removes a harness-induced deadlock possibility,
not a proven cause of the historical SM-303 timeout; it does not weaken the
220-second deadline or GPU/readback assertions.
The report is uploaded
on failed jobs and can distinguish adapter acquisition from later readback
hangs without relaxing the smoke, screenshot, WebGPU or renderer gates.
`python tools/test_webgpu_dso_browser_diagnostics.py` exercises the
fail-closed telemetry contract without a browser. This instrumentation is
not an explanation of an observed timeout, target GTX 1650 SUPER performance,
or human visual acceptance.

## Clean-package source and path safety

The clean source ZIP deliberately excludes `.git`, `.github`, generated `artifacts`, and named Python/cache debris. Every other symlink encountered in the source tree is now a **hard failure**, including dangling file links and linked directories. Previously `Path.is_file()` dereferenced file links, so a source-tree link pointing outside the repository could silently copy those external bytes into the ZIP. Even an in-tree link is rejected: a clean source archive must have unambiguous, regular-file inputs rather than materializing hidden link targets. Regular source files with multiple hardlinks are also rejected: an included pathname can alias a file outside the checkout without using a symlink, and this provenance cannot be established from the pathname alone. All multi-link source files fail closed, including internal aliases; normal single-link files and the existing exclusions are unaffected. Included non-regular filesystem entries (named pipes, sockets, devices) are likewise rejected instead of being silently omitted from the ZIP; normal directories are traversed and excluded trees retain their existing exclusions.

Archive members must use canonical POSIX forward-slash paths: a literal backslash in a POSIX source filename is now refused before ZIP construction, since Windows extraction interprets it as a separator and the previous normalization-only check could miss a collision with a real slash-separated path. Traversal and drive-qualified names are also rejected; an archive is not considered safe merely because the current CI host interprets a path differently. Win32-reserved device components (including extension forms), forbidden filename characters/control bytes, and trailing dots or spaces are now rejected as well; Linux otherwise accepts names that a Windows extraction can reject or normalize. Included source filenames are checked against this rule before ZIP creation, so any such refusal yields the existing structured `--report` failure without publishing an archive. The source preflight additionally refuses case-insensitive file and directory-prefix collisions (for example, `assets/Tile.png` versus `assets/tile.png`, or `Assets/a.png` versus `assets/b.png`). Different source paths can alias during Windows extraction, merging or overwriting content. Every member path prefix is compared using Unicode case folding **and NFC canonical normalization** before ZIP publication, rejecting visually identical composed/decomposed path aliases (including directory prefixes) that cannot coexist on normalization-insensitive macOS APFS. Both the direct member oracle and end-to-end structured refusal are regression-tested; the source fixture skips when the host filesystem already aliases the two forms. This is a conservative portability check, not a complete model of HFS+ legacy normalization tables, all filesystem-specific Unicode mappings, or Windows 8.3 alias rules. The failure is reported as `CLEAN PACKAGE FAIL` and, with `--report`, in the machine-readable report's `error` field. No archive is emitted on source preflight failure.

Output preflight also rejects **hardlink aliases**: `--archive` and `--report`
may have different normalized paths but share the same inode, allowing the
JSON report to overwrite the published ZIP. Existing output files (including
ones in excluded `artifacts/` or outside the checkout) must not be hardlinked
to any source-included file, because writing the output would corrupt that
source. The extra source-inode scan runs only when an existing output has
multiple hardlinks. This is a filesystem preflight guard, not a claim of
race-free operation against concurrent external filesystem mutation.

`--archive` publishes the generated ZIP **only when the full clean-package report is successful**, including required extracted files, provenance hashes and extracted regression checks. A failed run exits nonzero and does not create or overwrite the requested destination (an older destination file, if present, is left untouched); callers must use the exit status and report rather than archive existence as the success signal.

Archive publication is staged in a temporary file on the destination filesystem and atomically replaced only after the copy completes **and the staged bytes hash to the same SHA-256 digest as the validated temporary ZIP**. If any ordinary publication operation fails after validation (staging, copy, staged SHA-256 comparison, file-mode setup, or replacement), the command now records `ok: false` and an `archive publication failed: ...` error in the requested JSON report, exits nonzero, and does not claim that its pre-publication validation alone was sufficient. The two publication-report fault-injection regressions cover partial-copy exceptions and silently corrupted successful copies. This preserves the distinction between a validated temporary ZIP and a successfully published release artifact. This prevents an apparently successful but silently truncated/corrupted copy from publishing a bad release artifact, as well as avoiding truncation of an existing validated ZIP after disk-full or interrupted copy failures. Copy or digest mismatches remove the staging file and leave an existing destination untouched; symlink destination aliases keep their link while their already-preflighted resolved target is replaced. Existing output file permissions are preserved; a new output inherits the generated ZIP's mode rather than the staging file's private `0600` default. This is **not** an atomic transaction across ZIP and JSON report publication, nor a durability guarantee against sudden power loss. The six deterministic publication regressions cover interrupted copy, silent corrupt/short copy with no exception, successful replacement, permission preservation and symlink-alias retention.

Output destinations are also preflighted before any write. Existing destinations must be **regular files**: a named pipe could block a publishing run and a device such as `/dev/null` could consume a ZIP while making the command appear successful. Directories, FIFOs, devices and other special nodes fail before any output is written (with platform-appropriate regression coverage). Use `artifacts/` or an external directory for `--report` and `--archive`: specifying an included repository source path would cause self-inclusion on the next package run or overwrite a source file. The two destinations must be distinct after path normalization (including symlink aliases) **and conservative portable aliases of the entire resolved path (Unicode NFC/case-folding plus Win32 trailing ASCII dots/spaces on path components)**. This intentionally refuses nonexistent report/archive names differing only by case, canonical Unicode composition, or directory-prefix spelling on Linux CI as well: such names can alias on Windows/macOS, allowing a successful JSON report write to overwrite the ZIP. This also covers otherwise uncreated `release.zip` versus `release.zip.` or `release.zip ` and directory prefixes such as `Bundle` versus `Bundle.`; Windows-specific normalization is a conservative guard, not an assertion of every filesystem alias. Invalid output destinations return nonzero **without modifying either file**, and report a CLI error rather than writing JSON into an unsafe report location.

`python tools/test_clean_package_sources.py` provides isolated regular-file, exclusion, external/dangling symlink, linked-directory, portable-member, failed-extraction/no-archive, existing-archive preservation, output-alias and source/output overlap regression cases; it is required by both the normal regression runner and extracted-package validation. Symlink, FIFO and UNIX-socket creation cases skip only when the host lacks the relevant filesystem capability; hosted Linux CI executes them. This is source-package integrity evidence, not deployed PWA/cache, runtime, browser, or target-GPU release acceptance.
