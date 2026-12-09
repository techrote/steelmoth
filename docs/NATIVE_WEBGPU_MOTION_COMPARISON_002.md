# Ordinary motion and historical renderer comparison

`run_native_gameplay_campaign.py --mode motion --effect-room 0|1|2` reaches each
room through the original campaign's keyboard, pulse and door controls. It does
not assign position, progression, geometry, lighting or material ownership.

Targets come from the actual authored wet mask and foliage instances. Foliage
selection prefers a reachable macro receiver and derives the player's foot
offset and radius from the original actor-source method. Actual root/source
distances and per-target actor-only reference bend accompany GPU bend readback.
The controller leaves contact before recording 250 ms and 2 s recovery states.

Travel retains the existing 120-step render cadence. Four departure images are
presented at six-step intervals (100 ms of simulated time). These are sampled
motion observations, not a real-time playback or frame-pacing claim. Original
simulation steps still occur exactly once and all browser completion deadlines
remain enforced.

After the moving sequence, the game is held. The exact a95 historical rendering
modules are loaded in a private namespace; every remaining renderer dependency
must be byte-identical to a95. Current ordinary capture and selection modules are
listed separately. The historical presenter's old live-water read receives the
captured original event record through a presentation-only facade; the real
simulation and its events are never changed.

Each reference/candidate image pair consumes the identical recorded RenderScene,
clock, light population, camera, resolution, quality, original atlas/canvas
resources and independent effect options. Both histories are invalidated and
three identical frames are completed before capture. This isolates graphical
changes; it is not a comparison of continuous temporal histories or performance.
The two presenters submit sequentially, and reference resources are explicitly
retired while the ordinary game's device remains owned by its existing manager.

The final near-material state also receives the full independent effect matrix,
Original/Night pairs from one frozen HDR image, authored water-mask validation,
and actual forward receiver readbacks. A zero indirect contribution stays zero
when the original canonical producer has no valid donor. Changed-pixel counts
record output differences and do not substitute for visual acceptance.

The workflow preserves all raw states, source/module hashes, browser images,
readbacks, incomplete attempts and cleanup results. The exact historical
renderer replay is not a claim that a full historical application was run in a
separate process. Ordinary candidate campaigns and physical acceptance remain
independent obligations.
