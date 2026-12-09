# Native WebGPU effects — Renaissance 001

Disposition: **experimental / Draft / HOLD**. `Auto` remains WebGL2.
The cumulative candidate must retain exact-source physical GPU qualification and
owner acceptance before release or promotion. A completed software-adapter
frame, an isolated shader test and a CPU oracle establish different facts; none
is a substitute for a measured, accepted physical whole-game frame.

This document describes the native effects implementation and its test
boundaries. Exact-source CI reports and captured images accompanying the
candidate remain the authority for run results.

## Intake and presentation prerequisite

The cumulative source begins at [SM-505 PR #118](https://github.com/techrote/steelmoth/pull/118),
delivery commit `020f8813613b04d54c8edc682e66355674fba5ad`. Its physical
evidence describes a prior normal-game candidate. The owner rejected distant
self-shadow reconstruction as too weak or blurry; its default presenter kept
GTAO off and constructed no SSGI producer. Staged producers alone therefore did
not establish their contribution to ordinary gameplay.

[SM-700 PR #119](https://github.com/techrote/steelmoth/pull/119) and dependent
[PR #120](https://github.com/techrote/steelmoth/pull/120) provide a disabled CPU
visibility oracle and subsequent finite-input, bounds and supercover corrections.
They do not implement a native GPU atmosphere pipeline. SM-700/#39 and
SM-701/#40 retain their total-budget, adversarial-image and physical acceptance
requirements.

Effects were integrated only after the supervising parent reviewed actual
ordinary-game native presentation at
`600c6e2f46944b102c3087367931571dbd029ed3`: a completed 960×540 scene frame,
backend switching, resizing and fallback after real device destruction.
The hosted software browser required working WebGL2/WebGPU compositor interop;
a successful device acquisition without a completed visible canvas was not
counted as presentation.

That prerequisite established presentation, not visual acceptance. Both native
and fallback startup captures were very dark. The inherited post toe clips
ambient-only radiance: negative shadow lift and contrast above one can erase
detail before tone mapping. The independent native Night grade below makes
that choice explicit while preserving the authored comparison.

## Independent controls

The graphics menu exposes the following native-only selections. They do not
rewrite shared graphics settings or WebGL2 preferences.

| Runtime option | Values | Default | Effect |
| --- | --- | --- | --- |
| `gtao` | Off, Medium, High, Ultra | Off | Shared-depth horizon AO with accepted temporal stabilization |
| `ssgi` | Off, Medium, High, Ultra | Off | Bounded screen-space indirect light from direct-only colour history |
| `atmosphere` | Off, Medium, High, Ultra | Off | Faint quarter-resolution flashlight scattering |
| `waterLighting` | false, true | false | Canonical native direct and optional indirect light on water |
| `foliageLighting` | false, true | false | Bounded SSGI diffuse on eligible large foliage; existing direct shading is unchanged |
| `shadowEdges` | Raw, Detail, Soft | Soft | Existing reconstruction at strength 0, 0.35, or 1 |
| `presentationGrade` | Original, Night | Night | Authored post settings or a native-only readable toe |

Night is the provisional native presentation default after review of actual
960×540 Signal Orchard and Wet Relay captures. Original remains available for
an exact authored comparison. All optional effects remain Off and shadow edges
remain Soft. The final isolated grade matrix and owner acceptance are still
required. Effect quality is independent of the scene's WebGPU quality preset.

The browser API is:

```js
const effects = globalThis.steelMothWebGPUEffectsRuntime;
effects.settings();
effects.setOptions({
  gtao: 'Medium',
  ssgi: 'Medium',
  atmosphere: 'Medium',
  waterLighting: true,
  foliageLighting: true,
  shadowEdges: 'Detail',
  presentationGrade: 'Night'
}, { persist: false });
effects.diagnostics();
```

Omitted keys retain their current selection. UI changes persist in a separate
native-effects preference. Evaluation code should use `persist: false` and
record the entire returned options object.

URL equivalents are `webgpuGTAO`, `webgpuSSGI`, `webgpuAtmosphere`,
`webgpuWaterLighting=1`, `webgpuFoliageLighting=1`,
`webgpuShadowEdges` and `webgpuPresentationGrade`. Selecting these does not
select or admit the WebGPU backend: the established backend selector and
admission policy remain authoritative.

## Canonical composition and coverage

The native scene presenter owns one effects coordinator per native extent and
device lifetime. The coordinator borrows canonical resources and lazily creates
only selected producers.

The composition order is:

1. Native material ownership and shared depth hierarchy.
2. Optional GTAO and its temporal resolve.
3. Existing occluders, clusters, light dominance, hard DSO, DarkBloom and local
   self/contact visibility.
4. Streamed per-light opaque direct lighting; material/ambient visibility is
   combined once.
5. Optional SSGI resolves direct colour into the opaque output.
6. Optional flashlight atmosphere adds to the linear HDR opaque world.
7. Water, foliage and the remaining forward world stages.
8. Native post processing and existing top/guide/objective overlays.

The inherited compatibility backdrop fills material attachments but owns
**neither object ID nor primary depth**. GTAO and SSGI therefore operate on
actual owned sprites and materials. A small scene-wide pixel delta can reflect
limited owned coverage; it does not license synthesizing a competing floor
depth to amplify the effect. Native HD ground and rooted coverage use the same
ownership rules as the rest of the renderer.

Emissive material channels and canonical machinery/gameplay lights remain
authoritative. SSGI samples the actual direct/emissive HDR output rather than
inventing a second emissive light list. Water and foliage receive that shared
light source and, when available, the current incident indirect field.
Reflections retain the resolved world colour. The implementation introduces no
extra gameplay light quota or ownership authority.

## Native units

SM-505 rasterizes at the native framebuffer extent while SM-202 retains
authored ownership depth. Raster Y must be divided by the same `worldScale`
used by ownership before reconstructing a layer or projecting an authored
surface. G2.R already contains the shared encoded Material-v2 height.

- SSGI accepts `worldScale` independently of `pixelScale`, which controls
  bounded native trace radius. CPU and WGSL lane recovery and projected ray
  depth use the authored conversion. Scale one preserves staged-fixture
  compatibility.
- The native GTAO adapter scales horizon radius and the horizon-distance
  coefficient together. The pinned SM-600 WGSL, SM-601 history kernel,
  accepted controls and original producer remain unchanged.
- SM-702 water, foliage and tagged glass compare depth in authored units.
  Surface/light elevations use native units for direct-light vectors.
- Water wave and ripple phase uses authored coordinates, so resizing does not
  change wave wavelength in the game world.
- Foliage keeps authored height for tiny/medium/macro classification. Native
  scale cannot promote small grass into a large caster. Wind phase and normals
  use authored bend, while rendered displacement scales with native extent.
- Forward uniforms grow from 48 to 64 bytes to carry explicit world scale.
  The existing 80-byte foliage input and 48-byte output record sizes remain
  unchanged.
- Animation reads the captured game's scene time. A static evaluator must
  freeze that source time as well as camera and simulation state.

## GTAO and SSGI history

GTAO uses the shared hierarchy, owned material normals and object IDs. Its
stabilizer runs deferred, aggregated statistics; optional diagnostics do not
insert a blocking mapping into each native frame. Switching GTAO quality
explicitly invalidates its temporal history.

SSGI captures **direct-only HDR** before adding indirect light. Its history
never recursively accumulates already-composed GI. Shared object/depth/normal
tests and donor-set validation remain in place.

Room, device, backend, camera, native extent and relevant material/quality
changes reject history. GTAO or shadow-edge changes also reject SSGI history
because they alter direct donors even when the canonical light list is unchanged.

Gameplay contains continuously moving orbiters and fireflies. Hashing every
light position into a new history revision would keep the normal game
permanently cold. The coordinator therefore records authored-space canonical
light state and rejects discontinuities: topology/type changes, motion over six
authored units per frame, cone turns over six degrees, material colour changes,
and significant energy/range changes. Small continuous motion retains bounded
one-frame colour donors with the existing geometric rejection. This is an
explicit temporal tradeoff, not a claim of zero lag.

Turning either effect Off closes its owned producer and textures. Turning it
back on starts with new history. Room invalidation happens before the new frame;
resize rebuilds the native extent; close/device loss prevents resumed pending
compilation from entering later frame stages. Diagnostics retain the selected
options, effective state, source metadata and producer counts.

## Water, foliage and shadow edges

Water and foliage have separate receiver controls. Foliage indirect light permits
eligible large foliage to receive the current SSGI incident field; it does not
enable SSGI automatically or alter the existing direct-light calculation. With
SSGI Off, the incident input is neutral and foliage-only can correctly match the
base image. Tiny grass and medium foliage keep their existing shading. Water
lighting also enables canonical water-surface depth rejection, so it can change
occlusion with SSGI Off; its added indirect illumination requires a supported
SSGI field. Both paths borrow current canonical lights, ownership/depth and
visibility through the provenance-checked SM-702 factory, without retaining
incident views across resource or history-view changes.

The existing raw self-shadow trace remains the source for all shadow modes:

| Mode | Reconstruction strength | Intended comparison |
| --- | ---: | --- |
| Raw | 0 | Original unsmoothed trace visibility |
| Detail | 0.35 | Retains stronger narrow-shadow contrast while softening some aliasing |
| Soft | 1 | Existing full reconstruction |

Detail changes the strength of the same symmetric bounded reconstruction.
It adds no trace taps, private depth, blur target or extra light sample. CPU
reference checks demonstrate stronger thin-stripe contrast than Soft, but the
choice still requires actual matched gameplay images; this is not a statement
that the owner's earlier visual rejection has been resolved.

## Native Night grade

`SteelMothWebGPUNightGrade.apply(settings, mode)` returns a fresh settings
object. Original preserves authored post values. Night clamps only destructive
toe controls: negative shadow lift becomes zero and contrast above one becomes
one. Exposure, saturation, highlight controls, bloom and tints remain as authored;
positive shadow lift and contrast below one remain supported.

The native presenter applies the clone only at its post pass. Diagnostics
record both authored and effective values. Shared graphics state and the
qualified WebGL2 fallback are not mutated.

CPU tests use the actual Post transfer reference: inherited dark samples can
collapse to zero, while the neutral toe retains their differences and preserves
zero input when no positive lift is authored. Actual captures, not the numerical
reference alone, determine whether Night is a suitable default.

## Optional native flashlight atmosphere

`engine/webgpu_atmosphere.js` is an actual compute-and-composite producer,
separate from the disabled SM-700 CPU oracle.

It uses one quarter-resolution RGBA16F field, one 96-byte uniform and two
pipelines. Medium, High and Ultra use 12, 16 and 20 bounded ray samples.
Authored-space smooth density is stable under native scaling. Default strength
is 0.06 and density is 0.12; the output remains faint and bounded. There is no
temporal history and no hidden diagnostic readback.

The canonical player cone is preferred. Scattering requires its own hard DSO
driver ID: a different light's macro mask is never borrowed. A missing, dark,
malformed, out-of-surface or mismatched cone produces an explicitly neutral
field. Each light-to-receiver ray reads the shared SM-203 L0 range, canonical
SM-202 object IDs and same-light SM-303 hard macro mask. The emitter's own
object is excluded from ray self-occlusion. A blocker encountered along the ray
rejects its scattering even when the final receiver lies beyond finite macro
shadow throw.

The full-resolution additive pass rejects foreground canonical depth and
macro shadow and performs ownership/depth-aware reconstruction from nearby
quarter texels. This is intentionally conservative around silhouettes. It runs
in the same opaque-composition encoder, before water and post.

The limited ray sample count is not exact supercover traversal. Thin occluders,
beam sweeps, camera motion, foreground overlaps and quarter-resolution
discontinuities require actual adversarial visual evidence. This candidate does
not claim parity with every SM-700 oracle case, SM-701 temporal acceptance or
physical total-budget acceptance. Default Off and Draft/HOLD remain appropriate.

## DarkBloom correctness and matched-quality comparison

SM-304 uploads a dispatch list that includes the full grid on a cold frame and
the union of active and stale tiles on warm frames. SM-305 previously used the
active count to dispatch a prefix of that different list. The repair exports the
actual uploaded count and clears the tier field before GPU writes, including
CPU-to-GPU source transitions. Regression tests include off-origin active tiles,
movement, disappearance and invalidation; the old-count mutant fails.

The optional `reference`/`bounded` kernel factory compares two encodings of
the same accepted neighborhood. The reference kernel retains fixed 17×17 loop
bounds. The bounded variant stops at the largest effective quality radius.
Weights, accepted taps, output targets, radii, strengths, depth rejection and
upsampling are unchanged. Default is `reference` until actual matched-quality
evidence justifies a change.

Evaluation control, between completed frames:

```js
presenter.bloom.setKernelMode('reference'); // or 'bounded'
presenter.bloom.diagnostics().kernelMode;
```

Mode changes refuse overlapping updates and replace only the reduced
neighborhood pipeline. CPU loop/float equivalence is not GPU performance
evidence. A valid comparison freezes the same game state, time, camera, native
extent, scene/effect quality and post controls; warms each variant; records
whole-queue timestamps and supported per-command timestamps; verifies images;
and reports upload/host overhead and software-adapter limitations separately.

## Validation and evidence boundaries

Source-level checks available in the candidate include:

| Validator | Scope |
| --- | --- |
| `validate_webgpu_effect_native_units.js` | 916 native-coordinate and API assertions |
| `validate_webgpu_scene_effects.js` | 272 coordinator/history/material/reference/default assertions |
| `validate_webgpu_atmosphere.js` | 70 numerical, resource, provenance and lifecycle assertions |
| `validate_webgpu_atmosphere_gpu.js` | Actual production trace/composite/readback fixture; 28 checks across nine cases |
| `validate_native_night_grade.js` | 44 Post-reference and immutability checks |
| `validate_webgpu_dark_bloom_dispatch.js` | 11 uploaded-dispatch/tier lifecycle checks |
| `validate_webgpu_dark_bloom_radius.js` | 143,082 bounds/factory/mode checks and 16 exact float comparisons |
| `validate_sm702_forward_lighting.js` | 25 canonical forward-light/API lifecycle cases |
| `validate_sm505_presenter_lifecycle.js` | Initialization/render cancellation and error fallback boundaries |

The standalone atmosphere GPU probe also passed on Chromium 141.0.7390.37 with
Google SwiftShader: production WGSL compiled, all three quality levels matched
the CPU reference within half-float precision, additive HDR composition changed
actual target pixels, Off and mismatched-light cases were neutral, and macro and
foreground blockers rejected scattering. The attached JSON records every loaded
source hash. This isolated software-adapter fixture is separate from ordinary-game
captures and physical qualification.

Inherited SSGI reference, stabilization, lifecycle, transparent material, water
and foliage validators remain relevant. Tests that use mock GPU objects are
reported as CPU/mock evidence, even when they inspect WGSL source or simulate
allocation counts.

The actual-game matrix must retain:

- Original/Night and Raw/Detail/Soft image comparisons.
- Each effect alone and the combination, with selected options and source
  fingerprint recorded.
- Completed frames after cold histories, plus room, resize, Off/On, backend
  switch and actual device-loss behavior.
- Genuine campaign progress and qualified WebGL2 fallback captures.
- Exact-source portable delivery and matched-quality timing records.
- Physical GPU/browser qualification and owner visual acceptance as remaining
  release gates where not established.

Capture runners must wait for the pending frame before changing settings or
invalidating history. Freeze simulation, source render time and camera; reset
history explicitly between independent cases and settle multiple complete
frames. Post-only grade replay can isolate the same pre-post HDR, but its
limited-stage timing must not be described as a whole-game frame measurement.


## Authored water coverage correction

The ordinary presenter now converts retained RGBA canvas pixels to the scalar
coverage ABI expected by the existing water shore-field producer. It uses the
same authored WebGL2 predicate, alpha greater than 20 and red greater than 20,
without changing mask dimensions, the input canvas, water geometry or depth.

The earlier RGBA-as-scalar call consumed only the first quarter of the canvas
byte stream. Every authored wet room begins below that region: Wet Relay has
3,328 wet logical pixels, while Greenhouse Below, Pump Choir and Edge of Night
each have 3,584. They were incorrectly dry in the earlier native field. The new
nine-room mask regression and below-first-quarter/channel adversarial cases
reject the old callsite. Ordinary GPU qualification must also verify uploaded
field alignment and nonzero water output; a neutral water-toggle screenshot alone
cannot establish material coverage.


## Foliage state and remaining deformation limit

Ordinary native scenes copy the original gameplay foliage instances, UV arrays,
interaction-driven foreground blend and wind clock at the scene boundary. This
preserves the existing debounce and frozen-wind behavior without a second update
or a live mutable instance array crossing GPU awaits. Captured room/descriptor
identity is checked, and the ordering, raster and receiver diagnostics consume
that same completed snapshot.

The current native deformation path consumes wind but has no actor bend/recovery
source input. The foreground-classification repair must not be described as full
deformation parity with WebGL2. The 40-check regression uses the actual original
Game.update and actor-source code; its GPU resources are mocked. The separately
retained ordinary-game run remains necessary for visible output qualification.

The shared foliage-animation Off control is also honored by render-only native
parameters: quality, wind, interaction strength and bend are suppressed without
rebuilding or removing the authored foliage instances. Default/enabled uniform
bytes and both shader strings are unchanged. Temporary diagnostic readback
buffers are retired on success and failure, including partial allocation; these
observer cleanup checks do not substitute for a measured physical frame.
