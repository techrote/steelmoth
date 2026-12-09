# Native environmental completion 002

Disposition: **Experimental / Draft / HOLD**. Auto remains WebGL2. Physical GPU
performance and owner visual acceptance remain separate requirements.

## Actor-driven foliage

The a95 source captured authored instance geometry, UVs, the foreground blend and
the original wind clock. It omitted the original `InteractionField` sources from
the immutable RenderScene. The native compute shader consequently read wind only:
its CPU reference accepted actors, but ordinary native GPU deformation did not.

Completion 002 copies at most eight authoritative actor/wake records and their
two recovery events from the already advanced original gameplay field. It also
copies authored stiffness, damping and atlas flip. Captures reject invalid
nonfinite or over-cap sources and make independent nested copies before any GPU
await. No rendering call advances gameplay, the classifier or the interaction
clock.

The native packer evaluates the same radial contact, directional wake and damped
recovery expression used by the original foliage vertex shader. It performs at
most 208 instances by eight sources by two recovery events. The otherwise unused
input instance-index word now carries the authored interaction displacement;
compute input/output remain 80/48 bytes. The compute shader adds that displacement
to the normal bend and native tip displacement. Animation Off and interaction
strength zero remain exact neutral controls.

The ordinary raster now uses the original five rooted bands, cutoff and exponent.
Previously a single quad sheared all of its interior, and authored atlas flip was
not captured. The raster's per-instance descriptor is 48 bytes, up from 32: the
extra 16 bytes hold cutoff, exponent, quality and flip. At the unchanged 208 cap
this adds 3,328 bounded descriptor bytes. It writes no ownership/depth and changes
no geometry authority, collision, simulation or progression. The existing
canonical foreground classification and depth lanes still select composition.

## Verification boundary

The retained shader hashes in `validate_native_foliage_controls.js` identify the
prior no-actor shaders. New hashes deliberately identify the expanded native
motion shader; the original uniform bytes and unrelated control semantics remain
pinned. `validate_native_foliage_motion.js` checks authored-unit invariance,
analytic contact/wake values, damping recovery, source bounds, root lock, atlas
flip, immutability and the unchanged compute ABI. The original snapshot test now
mutates nested recovery data during an actual async presenter call and verifies
that the upload still consumes the frozen original snapshot.

`webgpu-foliage-smoke.html` additionally exercises actual compute/upload/readback
for contact, recovery after departure and Animation Off, with zero wind isolating
motion in this explicitly named fixture. This is a renderer regression fixture,
not artificial ordinary-game lighting or an owner visual acceptance image.

Matched ordinary-game moving captures, cumulative campaigns and exact-source
hosted GPU results must accompany admission. Source tests alone do not establish
that these shaders compiled or that the visual result is accepted.

## Thin-occluder visibility

The a95 atmosphere used the same 12/16/20 sparse positions both to integrate dust
and to look for intervening geometry. A one-pixel owner between those positions
could be missed. Completion 002 retains the density samples and adds a separate
adaptive visibility query borrowing the existing SM-203 range levels 0–8.

A segment's conservative bounds can skip only ranges that are empty or deeper
than the entire beam segment. A potential overlap splits the segment. At level
zero the query checks the actual segment against closed pixel cells and requires
a nonzero SM-202 owner other than the emitter before rejecting scattering. Thus
a coarse occupied box cannot itself create a false blocker. Closed cells include
edge and corner contact. Native ownership projection and the same-light hard DSO
mask remain the authorities. No new pyramid, blocker image or artificial depth
is created.

The shader uses a fixed 20-entry local stack and at most 256 segment visits per
quarter-resolution invocation. Exhaustion yields blocked/zero scattering. The
probe can lower that budget to prove this behaviour; normal options retain the
maximum. This cap is an upper work bound, not measured hardware performance.
The production producer still owns one quarter-resolution RGBA16F field and one
96-byte uniform. It borrows additional hierarchy views without owning them.

The independent reference uses closed-cell slab intersections. Its test sweep
compares those with an independently written integer-orientation segment/box
oracle, alongside edge, corner, near-miss, deeper-surface and emitter exclusions.
The isolated GPU probe additionally reads actual produced values for a one-pixel
column between the old dust taps, corner contact, an untouched neighbour and
budget exhaustion. Run:

```text
node tools/validate_webgpu_atmosphere.js
python tools/run_native_environment_probe.py --out artifacts/native-environment
```

The probe reports exact script hashes, browser/adapter identity and every real
GPU check. Missing adapters and incomplete check populations fail. It does not
turn its named fixture inputs into ordinary-game or physical acceptance.

Atmosphere remains non-temporal, preventing stale history from creating beam
trails. The same authored-space density is retained. Quarter-resolution
reconstruction, moving-beam stability and whole-frame target-hardware cost still
require matched ordinary-game captures and physical acceptance. A successful
isolated thin-blocker probe is not a claim that every full-resolution beam edge
is artistically qualified.

## Canonical foliage cone lighting

The inherited foliage compute path read the canonical light buffer but applied
point-light attenuation to every light, ignoring each light's cone type and
angles. The native foliage path now uses SM-204's angular edge and range fade
for cone lights. The point-light expression, receiver palette and independent
indirect-light policy remain unchanged. CPU and actual GPU fixture controls turn
the same cone toward and away from an unchanged receiver with ambient and wind
zero; the away case must be exactly unlit. These named regression controls are
separate from the authored-light ordinary-game gallery.

## Single authored foliage albedo

The a95 ordinary raster multiplied the actual sRGB-decoded atlas by the
SM-401 compute colour. That compute colour already contained a complete category
palette material response (`palette * illumination + palette * incident`).
The result was a product of two albedos. The original WebGL2 material instead
uses the authored atlas once, with a 4.5% tint mix. This is a consumer/material
mismatch, separate from whether the SSGI field contains supported incident light.

The native ordinary raster now divides the staged compute colour by its own
known nonzero palette to recover the direct/indirect illumination factor, then
applies the actual sampled atlas albedo exactly once. The palette values,
staged producer output and SM-702 root support/energy policy are unchanged. The
same root-derived factor is used; no new light, ambient floor, ownership or GI
support is introduced. Dark input remains exactly dark.

`benchmarks/native-webgpu-completion-002/foliage-albedo-audit.json` records exact
PNG and a95 frozen-scene hashes and the real authored texel statistics. It reports
how much the redundant palette reduced each material at equal unit illumination;
that is a numerical material audit, not an invented ordinary-game scene or a
measured GPU image delta. The actual textured response has separate source tests
and must be witnessed by cumulative native captures.

## Original grade finding

The a95 ordinary Wet Relay capture confirms that native Original is nearly black
while Night is readable. **Preserving the numeric settings does not establish
parity with the retained original WebGL2 output.** The original renderer uploads
albedo/background as ordinary `RGBA`, stores code-valued albedo in `RGBA8`, and
passes authored light RGB directly into its lighting shader. Its final post uses
the same numeric artistic controls in that code-value domain and terminates with
`pow(c, 0.96)`. Native SM-502 correctly decodes albedo and light colour to linear,
but inherits the old numeric toe/contrast in the linear working domain before
the IEC sRGB display transfer. Those are different grading semantics.

The source's `shadowLift=-0.1` and `contrast=1.12` can therefore remove native
linear radiance that the original code-valued lighting/grade would preserve.
The final display transfer cannot recover already clipped information. The
single-albedo correction above addresses a separate material error; it does not
by itself repair the grading-domain mismatch. Original legibility and actual
retained-renderer comparison remain open requirements, not qualified merely
because the parameters are unchanged. No light intensity, toe or gamma is tuned
to hide this difference.

`tools/native_grade_audit.js` supplies an untimed observer for that comparison.
It freezes the current ordinary game frame, disables only native optional
effects, selects Original, and records native material/opaque/world pixels. The
retained `WebGL2SceneAdapter` then consumes exactly the same current RenderScene
through original renderer methods. It does not advance gameplay or switch the
backend. The observer records corresponding original G0/G1/G2, pre-forward,
pre-post and presented pixels, the actual background bytes, scene/authority
hashes, settings and explicit colour-domain boundaries. Original foliage/water
authorities must stay unchanged, and it restores native presentation/options.
Its two image captures must be made between `initialize()`, `webgl()` and
`close()`. Pixel differences may also include the renderers' retained shadow and
material contracts; this observer does not label the comparison exact parity.
