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

Revised backdrop and authored water-mask bytes are copied when `consume` accepts
the scene, before it can enter the pending queue. Capturing only at `_render`
entry left another asynchronous gap: a keydown objective completion can rebuild
the bridge and backdrop, and the level menu can change rooms, before the next
ordinary frame. An already queued older scene could then borrow newer pixels or
fail the room-signature guard. The original update/render pair within a single
animation callback is synchronous; the reproduced gap concerns those separate
input events while native encoding is awaiting completion.

Each queue entry now retains its scene together with detached presentation
inputs. A cache of the latest captured revision is distinct from GPU-resident
revision tracking. Unchanged scenes share captured bytes without another pixel
scan, unchanged resident inputs avoid another upload, and resource rebuilding
can reuse the complete snapshot after its source canvas is retired. Backpressure
retains one active scene and at most one latest pending scene. Replacement drops
the superseded envelope; closure and failure release pending inputs and the
cache. No simulation update is added.

Room signatures remain checked at acceptance, and the water field remains
derived from the original authored mask. Wet Relay's 3,328 logical wet pixels
are not expanded, approximated or given synthetic ownership.

The ripple normalizer now handles a zero budget explicitly: JavaScript's
`slice(-0)` previously retained every source instead of none. The production
maximum remains twelve.

`validate_native_water_snapshot.js` exercises actual scene capture and bounded
source objects, later simulation updates, malformed identities, the zero-budget
case, and revised canvas retirement using mocked upload resources. Its 33
assertions are source/state evidence, not a browser or physical GPU pass.
`validate_native_presentation_queue.js` adds 44 assertions for the actual
production queue/capture/upload methods under controlled awaits, pending
replacement, source retirement, room changes, resource rebuilding and closure.
The [preserved before/after reproduction](../benchmarks/native-webgpu-completion-002/queued-presentation-source-reproduction.json)
records the intermediate render-entry implementation borrowing pixel 93 from a
newer source instead of queued pixel 17, and separately failing on a later room
change. The accepted-scene implementation preserves pixel 17 in both cases.
These small test bytes expose ownership; they are not authored visual evidence.
Existing nine-room coverage and ownership assertions remain separate gates.

The exact a95 Wet Relay capture contained eleven water-toggle changed pixels,
twenty-three SSGI-toggle changed pixels and zero foliage indirect-toggle changed
pixels. Earlier 31/25 observations belong to the preceding runtime identity.
The entrance camera and its flashlight are distant from the authored wet patch;
moving captures near actual materials are required before claiming meaningful
visual effectiveness. No light strength, ownership, geometry or grade transfer
function is altered by this correction.
