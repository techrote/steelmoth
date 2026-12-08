# Native WebGPU effects — Renaissance 001

Disposition: **experimental / Draft / HOLD**. Normal `Auto` remains WebGL2.
The current mission explicitly retains exact-candidate physical GPU and owner
acceptance gates. Earlier staged-effect measurements are not a current complete
game-frame budget.

## Intake and order

The cumulative source begins at [SM-505 PR #118](https://github.com/techrote/steelmoth/pull/118),
delivery commit `020f8813613b04d54c8edc682e66355674fba5ad`. Its physical evidence
establishes a prior normal-game candidate, but the owner rejected the distant
self-shadow reconstruction as too weak/blurry. Its default presenter leaves
GTAO off and does not construct SSGI; the existence of staged producers does
not imply they contribute to normal gameplay.

[SM-700 PR #119](https://github.com/techrote/steelmoth/pull/119) and dependent
[PR #120](https://github.com/techrote/steelmoth/pull/120) provide a disabled CPU
visibility oracle and subsequent bounds/supercover corrections. They are not
GPU pipelines or physical volumetric evidence. SM-700/#39 and SM-701/#40 remain
open; their total-budget and physical acceptance requirements are retained.

The parent must establish native ordinary-game presentation before integrating
new visual features. Unit-contract repairs can be tested independently first.

## Decision — explicit native raster conversion

SM-505 uses a native-size framebuffer while SM-202 retains authored ownership
depth. A native Y coordinate must be divided by the same `worldScale` used by
the ownership pass before reconstructing a layer or testing a physical surface.
G2.R already contains the shared encoded Material-v2 height; it is not divided
by native scale again.

- SSGI now accepts explicit `worldScale`, independently of `pixelScale` (bounded
  trace radius). Both CPU and WGSL layer recovery and ray projection use it.
  Scale one remains the standalone staged-fixture compatibility setting.
- The native GTAO adapter scales radius and horizon-distance coefficient
  together. The accepted SM-600 WGSL, SM-601 history kernel, reference policy,
  frozen controls and the original producer remain unchanged. The adapter uses
  the same ownership/depth/normal resources and adds no depth hierarchy.
- SM-702 water, foliage and tagged glass test depth in the same authored units.
  Native foliage height is converted once; glass light elevation is scaled
  once for the canonical native light buffer. The explicit forward uniform
  grows from 48 to 64 bytes, adding 16 bytes per active binding owner. Existing
  80-byte foliage input and 48-byte foliage output records remain unchanged.

`tools/validate_webgpu_effect_native_units.js` exercises canonical lane recovery,
ray-depth invariance, exact scale-one controls and actor/surface rejection across
native scales. It retains a counterexample in which omitted conversion chooses
the wrong lane. These are numerical/API-contract checks, not GPU execution.

## Geometry boundary

The inherited compatibility backdrop fills G0/G1/G2 but deliberately owns no
object ID or primary depth. Effects must not invent a competing floor depth
field to make it look like an owned surface. GTAO/SSGI operate on actual owned
materials; their coverage follows the native scene's ownership coverage.

## Verification recorded before visual integration

- Native unit regressions: **916 assertions PASS**.
- Inherited SSGI CPU/reference: **81 assertions PASS**.
- Inherited SSGI stabilization: **77 assertions PASS**.
- Inherited SSGI lifecycle: **18 cases PASS**.
- Inherited forward lighting/API lifecycle: **25 cases PASS**.
- Inherited transparent material contract: **81 assertions PASS**.
- Inherited forward fixtures: **67 assertions PASS**.

Actual WGSL compilation/readback, ordinary-game effects captures, combined
frame costs, Firefox behavior and physical qualification remain separate gates.
