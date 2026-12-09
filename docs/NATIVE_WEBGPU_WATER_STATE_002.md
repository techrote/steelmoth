# Native water and retained presentation state — completion 002

The a95 baseline renderer captured its ordinary RenderScene, then read the live
SurfaceFX water event collection after GPU awaits. A subsequent authoritative
simulation update could age, add or retire ripples while that older frame was
being encoded. This is a state consistency defect; it does not establish the
cause of every weak water-lighting comparison.

The ordinary scene bridge now copies the bounded original water events, room
signature and authored time. The native presenter accepts that snapshot only.
An absent water snapshot is neutral; it never falls back to later live events.
The original simulation remains the sole updater of water ages and lifetimes.

Revised backdrop and authored water-mask bytes are also copied before the first
render await. This prevents canvas retirement or a room change during encoding
from substituting newer presentation inputs. Unchanged revisions incur no
pixel scan. Room signatures are checked, and the water field remains derived
from the original authored mask. Wet Relay's 3,328 logical wet pixels are not
expanded, approximated or given synthetic ownership.

The ripple normalizer now handles a zero budget explicitly: JavaScript's
`slice(-0)` previously retained every source instead of none. The production
maximum remains twelve.

`validate_native_water_snapshot.js` exercises actual scene capture and bounded
source objects, later simulation updates, malformed identities, the zero-budget
case, and revised canvas retirement using mocked upload resources. Its 33
assertions are source/state evidence, not a browser or physical GPU pass.
Existing nine-room coverage and ownership assertions remain separate gates.

The exact a95 Wet Relay capture contained eleven water-toggle changed pixels,
twenty-three SSGI-toggle changed pixels and zero foliage indirect-toggle changed
pixels. Earlier 31/25 observations belong to the preceding runtime identity.
The entrance camera and its flashlight are distant from the authored wet patch;
moving captures near actual materials are required before claiming meaningful
visual effectiveness. No light strength, ownership, geometry or grade transfer
function is altered by this correction.
