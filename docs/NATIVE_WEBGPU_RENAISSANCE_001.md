# NATIVE-WEBGPU-RENAISSANCE-001

## Disposition

**Draft / HOLD.** Explicit WebGPU is a development candidate. Auto remains WebGL2.
No physical GTX 1650 SUPER, 1080p timing admission, Firefox native acceptance,
owner visual acceptance, merge or issue closure is inferred from hosted software runs.

The parent supervises exactly three specialists: native scene/ownership/lifecycle;
lighting and environmental effects; performance/compatibility/gameplay/delivery.
Production stays raw WebGPU/WGSL. Gameplay, authored content and the accepted
WebGL2 path are preserved.

## Intake and cumulative source

The cumulative branch starts at PR #118 commit
`020f8813613b04d54c8edc682e66355674fba5ad`, with main
`19701149dfbfa7378b853f0d365ca24b8402b399` unchanged.
SM-505 remained unaccepted: owner rejected overly weak/blurred shadows.
SM-700/701 remain open and the optional-effects full-frame budget is unproven.

Reviewed and reconciled integration work:

| Donor | Cumulative treatment |
| --- | --- |
| #121 | Fail-closed source collection, portable path safety and verified atomic archive publication; retain the release candidate's workflow contracts and extracted checks. |
| #122 | Capture readiness stages and bounded failure evidence; preserve SM-505 inspection/benchmark isolation. |
| #123 / #124 | DSO browser-stage evidence and file-backed browser logging without pipe deadlock. |
| #119 / #120 / #125 | Corrected disabled CPU volumetric reference and conservative supercover; this alone does not implement native atmosphere. |

Canonical ownership/depth remain unchanged. Native raster coordinates convert to
authored units before the shared depth kernel. Unowned floor material receives
lighting without acquiring invented object/depth ownership.

## First ordinary-game presentation gate

The inherited release candidate and the first cumulative hosted run failed before
a displayable native frame. Retain runs
[48183666487](https://github.com/techrote/steelmoth/actions/runs/48183666487)
and [48185097460](https://github.com/techrote/steelmoth/actions/runs/48185097460).
The latter showed the browser failing to allocate a WebGPU swapchain shared image,
followed by device loss. Passing isolated GPU textures was insufficient evidence.

A two-canvas diagnostic required both GPU queue completion and actual compositor
pixels: red retained WebGL2 and green WebGPU. Only the tested
`swiftshader-vulkan` profile passed. `VulkanFromANGLE` completed GPU commands but
produced white pixels and correctly failed. The chosen software profile uses
`--use-angle=swiftshader --use-vulkan=swiftshader --enable-features=Vulkan`.
This is an environment workaround, not a game feature or physical GPU result.

**Ordinary presentation was then established on commit
`600c6e2f46944b102c3087367931571dbd029ed3` before enabling new visual effects.**
Run [48187336644](https://github.com/techrote/steelmoth/actions/runs/48187336644),
job `147906334710`, presents normal `index.html` at exactly 960×540, DPR 1,
without a fixture scene or per-stage completion fences. It retains actual PNGs,
completed-frame counters, source hashes, backend switches, resize round-trip and
a real `GPUDevice.destroy()` fallback. No JavaScript exceptions were recorded.
Startup capture SHA-256:
`bb3e85cee151a40241867165b35047f21a0babb20d0ea05c9fa868f7e9e0f7ca`.
This proves display and lifecycle correctness; the very dark early captures
require separate presentation grading and do not constitute owner visual approval.

## Rendering repairs

Opaque ground/grass material coverage is restored. Rooted HD materials preserve
their four bend bands, taper, root and stable owner. Native HD sampling is nearest;
legacy glows keep their original filtering. Forward subrectangle UVs are retained,
and the 640-source-sprite bound remains independent of four-band vertex capacity.

Capture failure retires native presentation and resources before WebGL2 replay.
Unhealthy scene bridges refuse native reselection. Partial initialization and
repeated close are handled without leaving a native canvas over fallback.

Dark Bloom now consumes the actual current-plus-stale tile list uploaded by SM-304,
including all tiles on cold frames. Its tier map is cleared before the GPU rebuild.
The former active-tile count could index the wrong uploaded prefix and leave stale
lighting. The regression includes off-origin cold tiles, motion, disappearance and
CPU/GPU source transitions.

Native GTAO/SSGI/forward inputs have explicit authored/native scale adapters.
Optional effect activation, grade and performance measurements are separately
qualified; CPU unit checks alone are not accepted as visual integration evidence.

## Campaign and delivery evidence

The ordinary campaign controller uses real keyboard events and collision-constrained
movement. It does not set player coordinates, room indices, completed objectives
or collectibles. Required outcomes include nine rooms, 27 objectives, nine
fragments, eight door transitions, Mote recruitment/release, controls, editor
undo/redo, persistence, backend lifecycle and exact source retention.

On `600c6e2f`, WebGPU, WebGL2 and Auto nine-room campaigns passed in the run above.
Native job `147907879670` retained 120 passing checks, 7,485 actual simulation updates,
113 rendered frames and 14 PNGs: all nine rooms, 27 ordered objectives, eight real
forward doors, nine fragments, Mote recruitment/release, complete save reload and
actual device-loss fallback. Native artifact `16231730344` has ZIP SHA-256
`35ed4de39b27e5838b55e2608cd7240b8b8c8e70c2c3a5f3076cd8016d9c9ee4`. Later candidate
heads must repeat the campaign; success on an older head is not final-head evidence.

The standalone evaluator contains a local read-only host, the actual runtime and
a per-file SHA-256 manifest identifying its source commit/tree. Windows and Linux
binaries were compiled, tested and verified against extracted packages in the
same run. New source heads require rebuilt evaluators. No Python, Node or Go
installation is required for the recipient to play the compiled evaluator.

## Remaining acceptance work

Retain exact-source native/Firefox gameplay results, visual comparisons, raw
matched-quality GPU timestamp data and resource-lifetime evidence. Software
profiling is descriptive only. The physical programme remains 1920×1080 on the
GTX 1650 SUPER, with the established 300 warm-up / 600 retained samples,
three repetitions across eight canonical scenes, mean ≤12 ms and p95 ≤14.5 ms,
plus browser/driver identity and the existing physical guard. Owner acceptance
and Auto admission remain separate, unfulfilled gates.

## First optional native integration

After the ordinary presentation gate, the native presenter now instantiates the
optional effects coordinator. GTAO and SSGI have independent Off/Medium/High/Ultra
settings; water and foliage lighting have separate switches. The optional
quarter-resolution atmosphere uses 12/16/20 samples, the same-light DSO and
canonical L0 owner/depth, and adds its result in linear HDR. It never invents
floor ownership. Every effect remains Off by default. Raw/Detail/Soft
shadow modes preserve independent light ownership. Original/Night grading is
native-only and does not mutate the authored graphics or WebGL2 settings.

The current provisional defaults are optional effects Off, Soft shadows and
Night grade. Explicit Original preserves the inherited comparison. Night removes the destructive negative shadow toe and excess
contrast while retaining exposure, palette and emissive lighting. Actual hosted all-on Night captures restore readable terrain, machinery and
foliage in Signal Orchard and Wet Relay. The final strict grade pair must isolate
this effect from the optional producers; owner acceptance remains open.

## Animation, atmosphere and matched measurement checkpoint

The scene bridge now carries the original Game.render clock from procedural
layer descriptors into RenderScene.frame.timeMs. Native water and foliage no
longer receive a permanent zero time. The original Game.render method passed
104 clock/route/scale assertions; no alternate wall clock was introduced.

The production atmosphere shader ran in Chromium 141 with SwiftShader on the
local host: 28 GPU checks across nine cases passed, including three quality
levels, additive HDR, Off, wrong light, macro blockage and foreground ownership.
The source-hashed report is retained in
[atmosphere-gpu-probe.json](../benchmarks/native-webgpu-renaissance-001/atmosphere-gpu-probe.json).
This isolated GPU evidence does not replace the ordinary-game capture matrix.

The evaluator builder now stages exact committed Git blobs before compiling,
so Windows checkout CRLF conversion cannot produce different runtime source
under the same commit identity. Prior packages remain retained as earlier
checkpoint evidence; final source packages must be rebuilt and compared.

The first hosted stock Firefox headless attempt failed before the game existed:
that Windows environment refused WebGL2 context creation. The original failure
artifact is retained. A windowed attempt keeps the stock WebGPU preference and
records early bootstrap/capability errors without waiting for a generic timeout.

[Matched GPU measurement design](NATIVE_WEBGPU_MATCHED_BENCHMARK.md) records the
exact boundary, alternating kernel order, raw timestamp spans and byte-identical
HDR/residual requirement. Reference remains the default until actual evidence
supports a change. The final report must identify the precise measured head.

## Reconciled qualification failures

The retained SM-305 smoke failure used incomplete hand-written hierarchy bindings:
it uploaded a tile list without its actual dispatch count, so production correctly
refused the GPU spatial-index shortcut. The smoke now obtains real SM-304 producer
bindings and retains all original GPU/CPU checks. Actual GPU results cover cold
48 uploaded / 30 current tiles, moving 35 uploaded / 30 current / 5 stale, removal
30 uploaded / zero current, and restoration 30 / 30. All 71 checks passed; maximum
residual error was 5.96e-8 against the unchanged 2e-5 bound. See
[dark-bloom-dispatch-gpu.json](../benchmarks/native-webgpu-renaissance-001/dark-bloom-dispatch-gpu.json).

Windows portable alias validation now uses exact committed Git path records,
including path-prefix collisions. The adversarial fixture no longer depends on
creating two filenames that Windows folds into one. Exact Git-byte staging and
CRLF checks remain required.

The ordinary effects workflow now starts all optional producers through real URL
controls and tests their allocation, seven graphics-menu controls, restoration,
backend retirement, resize and actual device loss. Source tests are not reported
as proof that these all-on browser transitions have already passed.

The local Chromium 141 attempt at 960x540 is retained under
[2b0db756-effects/failed-960](../benchmarks/native-webgpu-renaissance-001/2b0db756-effects/failed-960/).
Its GPU process exited with code 9 repeatedly before a capture. Memory pressure
and the older browser are possible causes, not established diagnoses. Source
remained unchanged. It does not supersede the earlier Chrome 158 hosted native
presentation proof, and does not establish new graphics acceptance.

## b071 actual campaign, graphics and measurement checkpoint

Run [48194657756](https://github.com/techrote/steelmoth/actions/runs/48194657756)
retains exact-source native, WebGL2 and Auto campaign evidence for
`b071bc426828c6ffbe9b346bb93861f00e812d46`. Each passed 126 checks covering all nine
rooms, 27 ordered objectives, eight real doors, nine fragments and Mote
recruitment/release. Native recorded 7,502 actual simulation updates, 115 campaign
renders and 16 captures, including real device destruction followed by WebGL2.
The three reports have all 76 runtime files byte-matched to both portable builds.
Optional effects were Off for the complete campaign, so allocated-effects
retirement is separately tested by the all-on workflow.

The all-on hosted journey rendered ordinary Signal Orchard and Wet Relay with
GTAO, SSGI and atmosphere Medium, water/foliage lighting enabled, Detail shadows
and Night grading. It passed all 26 gameplay checks before the capture observer
attempted to serialize a cyclic Game instance. That observer failure remains
retained with its original report and actual images; it is not relabeled as a
completed graphics matrix. The constructor now returns only a scalar and the
next run repeats the complete matrix and all-on lifecycle.

Both matched native command timing runs passed three alternating paired repeats
at 960×540, Medium scene quality, effects Off, 10 warm-up and 30 retained samples
per variant per repeat. Room 0 means were 2,043–2,056 ms for reference versus
1,661–1,680 ms bounded; room 1 means were 2,067–2,078 ms versus 1,700–1,703 ms.
Every pair retained identical HDR and Dark Bloom output hashes. The reduction
was 17.77–18.75% across six repeats. These are actual GPU-command timestamps on
Chrome 158 / Google SwiftShader, not physical-GPU frame-rate admission. CPU scene
construction is excluded; queue-span and wall times remain separately reported.
The reference kernel remains the default pending the final combined-effects
measurement and physical qualification.

Windows and Linux standalone evaluators for b071 were independently verified:
87 ZIP members, all 84 packaged source files match exact Git blobs, and all 84
source files agree between operating systems. The Linux host also passed 11
actual HTTP checks and clean shutdown/reverification. A changed runtime head
requires newly built, independently source-checked evaluators.

## Qualification repairs after that checkpoint

The forward-material fixture exposed a two-ULP grass bend change caused by
reordering floating-point divisions at authored scale one. The repaired helper
preserves literal original arithmetic at scale one while retaining native-scale
conversion. The unpatched source reproduces the exact byte failure; the patched
actual GPU fixture passes all 86 original checks without changing tolerances.
The result records exact dependency bytes and browser/adapter identity.

Atlas upload now owns every newly allocated texture before any copy operation.
Failures in allocation, external copy, sampler, bind group or queue completion
retire all partial handles and retain the original error. Fifty-one fault checks
include the formerly leaking second-allocation failure; no image resolution,
source ownership or production fence count was changed.

Five asset-contract validators now follow the explicitly declared presentation
revision while retaining exact import ordering, cache membership and authority
checks. Two legacy SM-505 test mocks were reconciled with actual optional-Off
coordinator and stage-clock interfaces; their ownership and physical guard
assertions remain intact. The graphics-menu labels now have sufficient width
for the real option names shown in captured menu evidence.

The current r34 cache and renaissance-001-4 entry/module URLs identify this
cumulative source; core cache installation explicitly reloads each URL so an old
HTTP response cannot populate the new offline revision. Native Night is a
provisional presentation default, not owner acceptance. Auto remains disabled,
stock Firefox capability failures remain explicit, and software-enabled Firefox
runs are separately labeled diagnostics.


Foliage indirect light is a separately controlled SSGI receiver on eligible large
foliage. Its contribution is compared with SSGI already enabled; a neutral
foliage-only image is expected when SSGI is Off. The matched matrix retains both
cases instead of claiming an image delta from a missing incident field.

## Exact 668 graphics and compatibility checkpoint

The complete source/deterministic, clean-package, GLSL/MRT, WebGPU and WebGL2
pixel-parity Verification workflow passed for candidate tree
`8c7d2992febfb624f2490cedf84bba321fa5530d`. Its actual PR merge checkout was
`cf487dafee7bb38dde010da08f0208e745756970`; that entire tree is identical to
candidate `668d68189d0f0a38e676aff13ce9ef6d72c5f32d`. Thirty-three served SM702
closure files also independently match actual candidate bytes. All 86 material
GPU checks pass without a relaxed tolerance.

The exact-668 ordinary native presentation and allocated-effects lifecycle
passed. The strict Wet Relay grade pair uses one copied HDR input with SHA-256
`257286caa783f1721fda81a58617b953fcd1d5b7975cca24b6dd823cd41d5911`:
Original crushes terrain detail to black while Night restores navigable geometry.
All 13 frozen-scene cases retain scene/time/quality identity, explicit history
resets and three completed frames. GTAO, shadows, SSGI and atmosphere change
actual output; SSGI changes only 24 pixels in this particular scene and must not
be presented as a large visual upgrade. Neutral water/foliage receiver images
were investigated rather than counted as visible improvements.

That investigation identified a real presenter water-mask connection error:
RGBA ImageData had been passed to the shore-field API that consumes one byte per
pixel. The corrected runtime must convert the authored channel explicitly and
repeat ordinary Wet Relay coverage and graphics qualification. Earlier passing
matrix evidence remains a pre-correction checkpoint, not final water acceptance.

The exact-668 Windows/Linux evaluators have all 84 packaged source files matched
to Git and to one another, with actual compiled-host verification and 11 live
Linux HTTP/integrity/shutdown checks. Original Firefox attempts retained Windows
checkout-filter differences and a fresh-Marionette-realm observer failure.
The separate observer diagnostic serves a second checkout of exact 668, verifies
all 76 runtime file bytes against both heads, and uses the real page realm.
Firefox 161 / Microsoft Basic Render Driver completes the nine-room WebGL2
campaign. Its native adapter request returns null; successful fallback is
explicitly recorded as native-unavailable, never native Firefox acceptance.

The final Firefox workflow restores committed Git blob bytes directly before
serving, retains stock versus software preferences as separate rows, and records
injected controller bytes without Windows newline translation. It does not
change game source, WebGPU preferences, physical guards or Auto admission.

## Corrected water coverage and captured foliage authority

The water API consumes one coverage byte per logical pixel. The ordinary renderer
supplies RGBA ImageData, so the presenter now converts the existing WebGL2
predicate, red >20 and alpha >20, into a separate scalar mask. It preserves the
logical resolution, shore-field construction, ownership and production submission
sequence. The 34-check regression covers every authored room, late-row coverage,
channel thresholds, revision refresh and input-array independence. Wet Relay has
13 authored water tiles and 3,328 wet logical pixels; the former direct RGBA call
incorrectly produced zero. A mutation restoring that call fails the unchanged
full-bitmap assertion. The
[causal audit](../benchmarks/native-webgpu-renaissance-001/water-coverage-causal-audit.json)
separates these CPU connection checks from subsequent actual GPU output evidence.

The original Game.update already advances foliage interaction and depth
classification, and room/background changes refresh its descriptor. The captured
native scene carries a copied snapshot of that authority: instances,
interaction-driven foreground blend and wind time, bound to its room and
descriptor. Native rendering consumes the captured state without a second
simulation update. Frozen scene replay retains those exact consumed inputs
across asynchronous GPU work.
This also preserves the authored frozen-wind behavior and avoids zero-delta
classification that could never finish its foreground debounce.

Forty regression checks exercise the actual original Game.update, actor-source
method, generated instances and classifier, including actor overlap, wind freeze,
room/descriptor identity, no-alias snapshots, asynchronous capture and frozen
replay. The same overlap leaves flags at zero under the former zero-delta native
update. The native deformation shader still lacks actor bend/recovery input;
this correction establishes interaction-driven foreground classification, not
complete deformation parity with WebGL2. Seventy-three water observer checks and
24 bounded foliage receiver checks validate their readback/identity contracts;
mock readbacks are not ordinary-game GPU evidence.

The candidate workflow repeats the complete native nine-room campaign with both
default controls and all optional effects enabled. The latter holds Medium GTAO,
SSGI and atmosphere, both forward receivers On, Detail shadows and Night grade
through all room transitions before backend/resize/device-loss qualification.
Both rows retain separate source-bound reports and captures.

These corrections change the rendered source. Exact-668 graphics, campaign,
portable and timing records remain valid for their identified checkpoint. They do
not qualify the corrected water/foliage runtime, which requires new ordinary-game
captures, campaign/lifecycle runs, matched-quality measurements and rebuilt
source-matched evaluators. The default reference Dark Bloom kernel, optional
effects Off, Soft shadows, provisional Night grade and WebGL2 Auto selection stay
in place while those results and physical/owner gates are assessed.


## Animation control and diagnostic cleanup

The shared foliage-animation Off control now suppresses native render-only wind,
interaction strength and bend parameters, while retaining the authored descriptor
quality and instance geometry. Forty checks compare original WebGL2 uniform
behavior, actual native encode, seven accepted default/enabled uniform records,
and unchanged base/advanced WGSL hashes. Actor bend/recovery remains the separate
inherited limitation described above.

Foliage output, G-buffer pixel and canonical ownership-depth diagnostic readbacks
now retire every allocated temporary buffer through failure-safe cleanup. The
111-case fault suite covers partial allocation, encoder/copy/submit/map/decode
failures, successful copied results and preservation of the original exception.
The exact reconstructed source and tests passed real Node 24 after the local
executor restarted. Production shaders, submission order and ownership/depth
rules are unchanged; fresh hosted GPU execution remains required for this head.
