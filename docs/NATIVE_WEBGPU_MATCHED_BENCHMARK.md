# Native ordinary-scene matched GPU measurements

Disposition: **Draft/HOLD**. This software experiment does not grant Auto admission,
physical target acceptance, browser acceptance or owner approval.

The observer captures an actual RenderScene after ordinary campaign movement,
then replays exactly those inputs through the unchanged production presenter.
It does not use a render fixture, alternate material implementation, reduced
effect settings for one side, or a serial producer completion probe.

## What the experiment changes

Only the Dark Bloom shader's loop bound changes. The reference visits all
289 candidate offsets and rejects offsets outside the quality radius. The
bounded alternative visits exactly that radius. Quality, radii, strengths,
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
- **Callback wall time excludes** CPU construction of the original RenderScene,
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

The instrumentation has 12 command identity/order/lifetime checks; its
independent report validator has 16 adversarial evidence checks. These are
source tests and do not establish GPU performance. Actual numerical results
must be cited by exact run, source commit and retained raw report.

