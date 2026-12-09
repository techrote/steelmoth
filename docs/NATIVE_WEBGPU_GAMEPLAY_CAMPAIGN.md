# Native WebGPU ordinary-game regression

The campaign runner opens the unchanged ordinary `index.html` with the authored
nine-room game. It does not use `renderTest`, a fixture adapter, a replacement
scene, or direct writes to player coordinates/progress. A fresh isolated browser
profile prevents existing saves and graphics settings from contaminating a run.

## Commands

Install `tools/requirements-ci.txt` and use an installed Chromium-family browser.
The short presentation gate is suitable before integrating additional effects:

```text
python tools/run_native_gameplay_campaign.py --mode presentation --adapter software --backend webgpu --out artifacts/native-presentation
```

The complete campaign, with per-room JSON and real compositor PNG captures:

```text
python tools/run_native_gameplay_campaign.py --adapter software --backend webgpu --out artifacts/native-campaign-webgpu
python tools/run_native_gameplay_campaign.py --adapter software --backend webgl2 --out artifacts/native-campaign-webgl2
```

`--backend auto` verifies the retained Auto-to-WebGL2 policy. `--adapter default`
omits software-adapter forcing; it does not itself certify physical GPU identity.
`--browser` accepts an installed executable, `--root` selects a source checkout or
extracted evaluator, and `--width`/`--height` retain the actual chosen native
extent. A recorded observer-only CSS rule removes the ornamental frame border
and app padding, making the game framebuffer match that viewport exactly; no
scene/material/quality settings change. The default is 960 x 540 at DPR 1 for bounded software correctness work;
1080p results require explicitly requesting and executing 1920 x 1080.

Every output directory must be new. Failed attempts retain partial campaign
state, the original browser log, JavaScript errors, failure screenshot where
available, exact runtime/controller SHA-256 maps, and an evidence manifest.
Changed source during execution fails the report. Each startup stage constrains
individual browser protocol calls to the same stage deadline, then restores the
overall deadline so failure capture and teardown remain possible.

## What the campaign executes

- DOM keyboard events pass through the ordinary keyboard handlers. The game's
  collision-aware path finder supplies waypoints; movement still runs through
  the original player update and collision solver at 1/60 second steps.
- All 27 objectives are completed by the real pulse handler within interaction
  range. Far-away pulses cannot grant progress, and next areas remain locked
  until the required objectives are complete.
- All nine authored fragments are approached and collected. Mote is recruited
  in Dusk Switchyard and released by the Edge Station objective.
- All eight forward transitions occur by approaching the real door and running
  the game's transition/update logic. The observer never assigns room indices.
- The graphics menu, backend selector, pause/resume and pointer flashlight remain
  accessible. An editor transaction is painted, undone, redone, and undone again;
  authored room data and gameplay progress must be restored exactly.
- Explicit backend round trips preserve gameplay and retire the old presenter.
  Two viewport extents exercise native resource resizing. Calling the browser's
  actual `GPUDevice.destroy()` must resolve device loss and restore WebGL2
  presentation while preserving progress. This is not a spontaneous driver reset.
- A fresh page bootstrap must reload all completed objectives, fragments, final
  room, and Mote's release from the real save data.

## Evidence boundaries

The observer takes ownership of frame scheduling while calling unchanged game
update/render methods. It presents selected simulation steps and every objective
checkpoint; it does not measure real-time input latency or claim that every
simulated step was displayed. Cosmetic random choices use a fixed seed. Ordinary
game time APIs, collision rules, authored maps and progression remain unchanged.

The runner asserts actual `presentationBackend`, completed GPU frames, one owned
presentation surface, absence of game/JavaScript/WebGPU errors, and the unchanged
Auto admission gate. A WebGPU campaign that silently falls back fails. WebGL2 has
its own complete run and evidence; a successful fallback event is not full WebGL2
campaign qualification by itself.

These results establish automated source-specific gameplay/rendering correctness
in the recorded browser/adapter. They do not establish physical GTX 1650 SUPER
performance, Firefox support, human visual approval, live PWA update acceptance,
or release admission. The existing physical SM-505 timing/qualification gates
remain unchanged. Draft/HOLD remains until physical GPU and owner acceptance.

The negative evidence controls are:

```text
node --check tools/native_gameplay_campaign.js
python tools/validate_native_gameplay_campaign.py
```

They reject incomplete/reordered progress, silent backend fallback, changed Auto
policy, failed checks, manufactured hardware/visual acceptance, and source drift.
They do not substitute for execution of the actual browser campaign.

## Hosted software profile

The runner's software default is `swiftshader-vulkan`: ANGLE SwiftShader plus
`--use-vulkan=swiftshader --enable-features=Vulkan`. The independent native-canvas
interop run 48187336644 verified both retained WebGL2 red pixels and native WebGPU
green pixels on Chrome 158; all four alternative profiles failed that gate.
This is an environment configuration for software correctness runs. It does not
alter game quality, select physical hardware, or qualify performance.

`--software-profile baseline` preserves the original environment for diagnosis.
`--adapter default` applies no SwiftShader/Vulkan forcing. Every report records
the selected profile, full browser command and actual adapter identity. The
short presentation run now records actual collision-constrained keyboard
movement and its before/after position in addition to the startup capture,
modal/input controls and renderer lifecycle checks.

## Actual Firefox campaign

`tools/run_native_gameplay_firefox.py` uses the same collision-constrained
campaign controller in the installed native Firefox process. It inserts only
the minimal seed/error/extent observer before ordinary index scripts; there is
no render fixture or harness. Install Selenium in the engineering environment,
then provide explicit installed browser/driver paths:

```text
python tools/run_native_gameplay_firefox.py --browser <firefox.exe> --geckodriver <geckodriver.exe> --backend webgpu --mode presentation --out artifacts/firefox-native
python tools/run_native_gameplay_firefox.py --browser <firefox.exe> --geckodriver <geckodriver.exe> --backend webgl2 --mode campaign --out artifacts/firefox-webgl2
```

The runner never invokes Selenium Manager or installs a browser. Stock WebGPU
preferences are retained; `--webgpu-preference-override` is a separately recorded
experimental configuration. `--window-mode headless|windowed` is also explicit.
The existing guarded physical Firefox diagnostic remains unchanged.

Native API/adapter unavailability is recorded as `unavailable`. The natural
WebGL2 fallback can still complete movement or the full campaign, but a requested
native run exits 2 and remains a native non-pass. A renderer/shader fault is
`failed` and exits 1. Only actual normal-game native presentation and all requested
checks produce a native PASS. Independent WebGL2/Auto campaigns can pass on their
own terms. No case claims physical GPU, performance or owner acceptance.

Run `python tools/validate_native_gameplay_firefox.py` for the seven observer,
capability, preference-isolation and stage-deadline negative controls. These do not substitute for browser execution.

## Matched ordinary native effect captures

Run the real controller to an authored room, then compare isolated native options:

```text
python tools/run_native_gameplay_campaign.py --adapter software --backend webgpu --mode effects --native-effect-profile all --effect-room 1 --out artifacts/native-effects --timeout 1800
```

Room indices are zero based. Room 1 is Wet Relay; the controller reaches it by
completing room 0's real objectives and walking through its door. It then holds
the actual gameplay position, state, authored graphics, camera, native extent,
quality and logical time. There is no fixture or teleport. Every full case
replays the same captured ordinary RenderScene through the production presenter.

The eleven cases are Original grade, Night grade, Raw/Detail/Soft shadow edges,
GTAO only, SSGI only, water lighting only, foliage lighting only, atmosphere only,
and their combined Medium configuration. Effect cases use Night grade for readability.
Histories are explicitly invalidated before three completed frames, retaining
real prior direct-colour donors for SSGI. Each case has a compositor PNG, native
option fingerprint, common scene/gameplay/authored-quality hashes and complete
producer diagnostics. `effects-frozen-ordinary-scene.json` retains the actual
captured scene. Pixel differences against the Night baseline describe changed
output; they do not approve its artistic quality.

A separate strict Original/Night optical pair copies the actual composed
RGBA16F HDR world once and hashes its exact bytes. Both captures replay the
production post pass and every original GPU post/effect/top/objective/guide
layer from that identical input. These observer submissions are separately
labelled; they do not increment or impersonate complete presenter frames and
are not full-frame performance samples. Original native options are restored
and the observer-owned HDR texture is destroyed after capture.

Changing effects or grade changes quality. These comparisons cannot establish
an optimization speedup at matched quality. Such timing requires identical
scene/settings and separate raw GPU/host timing evidence. Physical performance
and owner acceptance remain false in all capture reports.

`python tools/validate_native_effect_capture.py` runs seven negative controls
for scene/quality drift, missing cases/captures, wrong effect isolation,
uncompleted frames and false acceptance claims.

## All-effects lifecycle and visible controls

`--native-effect-profile all` selects Medium GTAO, SSGI and atmosphere, water and
foliage lighting, Detail shadows and Night visibility through the ordinary URL
controls. It is restricted to an explicit WebGPU request; defaults and Auto
remain unchanged. The effects run starts with these resources allocated, crosses
the actual first room boundary, executes its isolated comparisons, restores all
initial controls, and then exercises backend retirement/reselection, two real
resizes and actual device destruction. Every checkpoint records exact selections
and allocated producer state. Retained coordinator/producer references must
report closed and all coordinator producer slots must be cleared after backend
retirement and device loss; these checks do not measure physical memory usage.

The Chromium runner also opens the real graphics menu with G, checks the seven
independent controls against actual runtime selection, captures that visible
menu, and returns to gameplay. This is separate from calling the option API for
the matched capture matrix.

For an extracted verified snapshot, `NATIVE_SOURCE_IDENTITY.json` can identify
the externally verified GitHub commit/tree and exact runtime Git blob/SHA-256
maps. Every served runtime file must match both hashes. Reports explicitly
distinguish this external association from a local Git checkout; a mismatched
or incomplete manifest fails before browser execution.

## Firefox context diagnostics on hosted Windows

Both stock headless and stock windowed Firefox 161 attempts failed before game
bootstrap on the recorded hosted Windows environment: the browser refused its
retained WebGL2 context with `AllowWebgl2:false`. The windowed evidence is run
48194657756, job 147931308266, source b071bc426828c6ffbe9b346bb93861f00e812d46.
Those failures remain part of the qualification record.

Mozilla [bug 1970486](https://bugzilla.mozilla.org/show_bug.cgi?id=1970486)
documents the same context restriction on GPU-less Windows and a preference
that permits software ANGLE context creation. The optional
`--webgl-force-enabled` flag sets only that explicit preference in the disposable
test profile. It leaves the stock default and WebGPU preference unchanged,
records `webglForceEnabled: true` and `stockGraphicsPreferences: false`, and
records the actual adapter/renderer once the game starts.

```text
python tools/run_native_gameplay_firefox.py --browser <firefox.exe> --geckodriver <geckodriver.exe> --window-mode windowed --webgl-force-enabled --backend webgl2 --mode campaign --out artifacts/firefox-context-diagnostic
```

A successful run with this option would qualify that recorded diagnostic browser
configuration. It cannot convert the original stock failures into passes, prove
native WebGPU presentation, or grant physical/owner admission. A separate native
request still requires actual native presentation; API/adapter unavailability
remains a native non-pass even if its natural fallback works.
