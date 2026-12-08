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
Changed source during execution fails the report.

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
