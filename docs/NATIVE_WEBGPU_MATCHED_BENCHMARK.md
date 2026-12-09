# Native ordinary-scene matched GPU measurements

Disposition: **Draft/HOLD**. This software experiment does not grant Auto admission,
physical target acceptance, browser acceptance or owner approval.

The observer captures an actual RenderScene after ordinary campaign movement,
then replays exactly those inputs through the unchanged production presenter.
It does not use a render fixture, alternate material implementation, reduced
effect settings for one side, or a serial producer completion probe.

## What the experiment changes

The optional Dark Bloom kernel prunes work without changing the accepted output. The reference visits all
289 candidate offsets and rejects offsets outside the quality radius. The
bounded alternative visits exactly that radius and rejects each tier's out-of-radius candidates before fetching the four full-resolution core texels. Quality, radii, strengths,
targets, canonical ownership/depth, temporal policy, reconstruction and final
presentation remain identical. The reference kernel remains the shipped
default until independent measurements and exact output comparisons justify
any subsequent change.

Runs reach authored room 0 or 1 through the real game controller. The workflow
covers effects Off in both scenes and all optional effects at Medium in room 1;
water and foliage lighting are on in the all-effects profile. Both kernels always
use exactly the same settings. Each repeat
has both kernels, with the order alternating between repeats. Each case has
10 warmup frames and 30 retained frames by default; three repeats produce
180 retained timestamp frames per scene. The frame clock, scene, camera,
lights, extent, effects and graphics settings remain frozen. Every case
retains an actual PNG plus the hashes of the full RGBA16F world and R32F
Dark Bloom residual. Any different output byte fails the comparison.

## Timing boundaries

- **Command GPU time:** sum of timestamp-bracketed production command submissions.
  Each start marker, original command buffers and end marker are submitted
  atomically. This excludes idle gaps while JavaScript prepares later commands.
- **Queue span:** GPU timestamp interval from before the frame callback until
  after it completes. It can include host-induced GPU idle time and separately
  queued uploads. It must not be presented as pure shader execution.
- **Callback wall time:** host elapsed time, retained separately.
- **Uploads:** writeBuffer, writeTexture and external-copy calls plus available
  source byte counts are retained separately. Their GPU cost is not claimed
  inside command GPU time.
- **Replay callback wall time excludes** CPU construction of the original RenderScene,
  browser compositor and display scanout. The final native post-processing
  command is included. Untimed texture readbacks verify exact output;
  readback latency is not GPU execution time.
- **Command breakdown:** repeated command labels are samples of individual
  submissions, not aggregate per-frame stage totals.

All production submissions must be covered. Missing timestamps, observer
restoration failure, source drift, changed settings, dropped or extra frames,
changed output pixels, invalid durations or more than the bounded submission
capacity fail the report. No CPU/FPS substitute is accepted.

## Reproduction

First run the actual two-canvas compositor probe and use its passing software
profile. Then, from a clean checkout with the CI Python requirements installed:

~~~sh
python tools/run_native_frame_benchmark.py --room 0 --software-profile swiftshader-vulkan --warmup 10 --samples 30 --repeats 3 --out artifacts/native-timing-room-0
python tools/run_native_frame_benchmark.py --room 1 --software-profile swiftshader-vulkan --warmup 10 --samples 30 --repeats 3 --out artifacts/native-timing-room-1
python tools/run_native_frame_benchmark.py --room 1 --effect-profile all --software-profile swiftshader-vulkan --warmup 10 --samples 30 --repeats 3 --out artifacts/native-timing-room-1-all
~~~

Each output directory is new and retained even on failure. It contains source
identities, browser/adapter/host identity, full per-frame/per-submission records,
comparisons, captures, errors, observer sources and SHA256SUMS.txt.

The ordinary gameplay workflow runs this experiment after real native
presentation succeeds. These runs deliberately request SwiftShader software.
The established physical GTX 1650 SUPER 1080p campaign remains a separate
guarded entrypoint: its 300 warmup / 600 samples, three repeats, eight scenes,
12 ms mean / 14.5 ms p95 budgets and browser/owner gates are unchanged.

## Evidence status

The timestamp instrumentation has 12 command identity/order/lifetime checks;
the complete-frame observer adds 14 original-method/deadline/restoration checks,
and the report validator has 24 adversarial evidence checks. These are
source tests and do not establish GPU performance. Actual numerical results
must be cited by exact run, source commit and retained raw report.


## Complete ordinary-frame boundary

The original render path now supplies its existing frame timestamp to firefly
light selection and player action-frame selection. These render-only decisions
previously read the advancing wall clock even when the rest of the scene was
frozen. The 900ms firefly selection period, authored lights, action deadline and
simulation remain unchanged. Calls to `collectLights()` without a timestamp
retain their existing current-clock behavior. CPU timing hooks still use the
real wall clock. Source-executed tests retain the moving-wall-clock negative
witness and require identical lights/sprites at one frozen frame timestamp.

`--frame-boundary ordinary` invokes the original `Game.render` on every retained
frame. It includes the normal RenderScene bridge and observes the original native
presenter drain until actual GPU command completion. The simulation time and
state remain frozen. Every scene field except the monotonically increasing
`frame.sequence` must match the captured ordinary workload, including geometry,
foliage state, authored lights, quality, animation clock and materials. No
simulation step or presenter replacement is introduced by the observer.

The report retains `completeFrameWallMs`, original Game CPU preparation and
synchronous scene-submit hooks, original drain wall time and the presenter's
host completion notification wait. These host intervals overlap; they must not
be summed into a synthetic frame time. Complete host frame time excludes the
simulation update, animation-frame scheduling, browser compositor and scanout.
The existing command GPU sum and broader queue span remain separate timestamp
measurements. GPUDevice creation calls and their synchronous host durations are
retained with per-label counts; driver allocations and pure encoding cost are
not inferred from those calls. Timestamp instrumentation encoders are excluded
from production creation counts by their label prefix.

```text
python tools/run_native_frame_benchmark.py --frame-boundary ordinary --room 1 --effect-profile all --warmup 10 --samples 30 --repeats 3 --out artifacts/native-complete-frame --timeout 1800
```

The default `replay` mode preserves the earlier experiment boundary. Its CPU
scene-construction cost remains unavailable. The complete-frame mode cannot
claim replay coverage or compare a pair using different boundaries.

## Source a95 independent baseline audit

The completion-002 intake independently recalculated the three original
artifacts from workflow `48216291486`, all at source
`a95b3a9932ddfdbb6566e7423fde7565fcfb6c5a` and tree
`f463d8f7641166b88cae8b08be10b2379ad53e1d`.

| Ordinary scene | Artifact | Original bounded command-mean reduction across three repeats |
| --- | --- | --- |
| Signal Orchard, effects Off | 16242978815 | 20.41–20.83% |
| Wet Relay, effects Off | 16244261945 | 16.12–16.24% |
| Wet Relay, all effects | 16243113947 | 14.00–15.33% |

These observations comprise 540 retained frames and 15,840 actual production
submissions. All 57 checksum entries, every profile's 76 runtime files, exact
paired HDR/residual bytes and final compositor PNGs were independently checked.
The retained command means are approximately 1.37–2.65 seconds on hosted
SwiftShader at 960×540. They establish no physical frame budget.

`tools/verify_native_frame_artifact.py` independently reads the artifact ZIPs,
compares runtime bytes with the exact Git commit, and recomputes distributions
and command sums. It does not execute archived code.

The completion-002 candidate also reuses identical Dark Bloom uniform uploads
and tier bind groups by exact buffer/pipeline identity. Quality changes,
resizes and replaced resource handles require fresh uploads/bindings; failed
queue writes cannot publish cache state. No whole-frame or target-hardware
speedup is inferred from CPU invariants. New candidate effects, image identity
and timing require source-matched executed evidence.
