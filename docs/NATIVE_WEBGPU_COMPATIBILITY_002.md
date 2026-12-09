# Native WebGPU compatibility and lifecycle — Completion 002

Disposition: **experimental / Draft / HOLD**. Auto continues to choose WebGL2.
This document separates observed platform capability from mandatory application
behavior. Neither a good error screen nor playable fallback qualifies native
presentation.

## Frozen predecessor and actual Firefox causes

The investigated predecessor is source
`a95b3a9932ddfdbb6566e7423fde7565fcfb6c5a`, tree
`f463d8f7641166b88cae8b08be10b2379ad53e1d`, from
[PR #126](https://github.com/techrote/steelmoth/pull/126). Its original
[playable-candidate run](https://github.com/techrote/steelmoth/actions/runs/48216291486)
is retained unchanged.

| Original job | Actual observation | Evidence disposition |
| --- | --- | --- |
| [Stock Firefox WebGL2 campaign, 148004860462](https://github.com/techrote/steelmoth/actions/runs/48216291486/job/148004860462) | Firefox 161 / build 20261118180411 on Windows Server 2025 refused the ordinary WebGL2 context: `AllowWebgl2:false restricts context creation on this system.` No room ran. | Platform context unavailable; ordinary startup message also defective. No gameplay pass. |
| [Stock Firefox WebGPU presentation, 148004860467](https://github.com/techrote/steelmoth/actions/runs/48216291486/job/148004860467) | The same WebGL2 refusal stopped the original `Game` constructor before native negotiation. `nativeCapability` was null. | Native capability and presentation not observed; do not infer a null WebGPU adapter from this row. |
| [Configured Firefox WebGL2 campaign, 148004860432](https://github.com/techrote/steelmoth/actions/runs/48216291486/job/148004860432) | Explicit `webgl.force-enabled=true` used ANGLE / Microsoft Basic Render Driver / D3D11. Nine rooms, 27 objectives, 12 captures passed with unchanged source. | Software-configured ordinary WebGL2 correctness only. |
| [Configured Firefox WebGPU wrapper, 148004860463](https://github.com/techrote/steelmoth/actions/runs/48216291486/job/148004860463) | Both preferred and forced-fallback adapter requests returned null. Firefox logged that WebGPU was disabled. The fallback controls/movement ran; this presentation-mode job ran zero campaign rooms. The report had `ok:false`; an exit-2 wrapper made the job green. | Native UNSUPPORTED; limited fallback behavior only. Original wrapper success is not a renderer pass. |

These observations distinguish browser/runner graphics policy from a renderer
shader regression. There is no evidence that packaging or the corrected SM-505
reselection observer caused either stock Firefox failure. The earlier SM-505
30-second observer failures and their original artifacts remain adverse evidence;
the corrected bounded reselection observer is unchanged by this work.

## Ordinary startup correction

The existing game still constructs its WebGL2 compatibility producer before
building a native presentation scene. Both choices therefore require WebGL2 at
bootstrap. Removing that dependency would require a separately qualified scene
producer change; it is not hidden by a diagnostic-only WebGPU demonstration.

`acquireWebGL2Context` retains the existing context attributes and records the
browser's bounded `webglcontextcreationerror.statusMessage` evidence. Only an
actual null context produces the typed `WEBGL2_CONTEXT_UNAVAILABLE` result.
Thrown context errors, asset errors, shader errors and unknown application faults
remain application failures.

The ordinary error screen now shows the error message as well as its stack,
keeps browser details available, and gives `file://` advice only for an actual
file URL. HTTP(S) context refusal explains the graphics requirement instead of
incorrectly claiming the user opened a file. All details use `textContent`;
error text is never interpreted as HTML. A structured
`steelMothStartupFailure` record and `data-startup-state` expose the same result
to observers. Existing devices close, and later asynchronous backend installation
does not request a new device for a failed game.

## Hosted correction checkpoint

[Run 48407103542](https://github.com/techrote/steelmoth/actions/runs/48407103542)
executes source `bdbcf656b20bb23c513b297e4d17bc36cb89e0f0`, tree
`f90344d47c2e46f5b26d9c2b034b80beefdce51f`. The
[retained emitted records](../benchmarks/native-webgpu-completion-002/firefox-checkpoint-bdbcf656-log-extraction.json)
show the corrected distinction in actual ordinary browser execution:

| Completed job | Mandatory application behavior | Requested renderer | Observed gameplay |
| --- | --- | --- | --- |
| [Injected capability boundaries, 148672249200](https://github.com/techrote/steelmoth/actions/runs/48407103542/job/148672249200) | All five cases PASS: WebGL2 disabled with Auto/native selection, absent WebGPU API, null adapters and rejected device request. | Deliberate faults; no native capability qualification. | Original controls/movement and WebGL2/Auto fallback selection where startup remains supported. |
| [Stock Firefox WebGL2, 148672249859](https://github.com/techrote/steelmoth/actions/runs/48407103542/job/148672249859) | PASS, visible unsupported startup with no native resource or unhandled application error. | UNSUPPORTED, exit 2 retained. | No game; zero rooms/objectives, one error-screen capture. |
| [Stock Firefox WebGPU, 148672249999](https://github.com/techrote/steelmoth/actions/runs/48407103542/job/148672249999) | PASS, the same supported rejection contract. | UNSUPPORTED; native capability NOT_OBSERVED, exit 2 retained. | No game; zero rooms/objectives, one error-screen capture. |
| [Configured Firefox WebGL2, 148672249584](https://github.com/techrote/steelmoth/actions/runs/48407103542/job/148672249584) | PASS, nine-room campaign. | PASS with explicit `webgl.force-enabled=true`. | Nine rooms, 27 objectives, 12 captures, unchanged source. |
| [Configured Firefox WebGPU, 148672250019](https://github.com/techrote/steelmoth/actions/runs/48407103542/job/148672250019) | PASS, original fallback controls and movement. | UNSUPPORTED, typed `WEBGPU_ADAPTER_UNAVAILABLE`; exit 2 retained. | Limited fallback checks, zero campaign rooms/objectives, two captures. |

The stock jobs used Firefox 161.0 / build 20261118180411; the configured jobs
used Firefox 161.0.1 / build 20261130185826. The host still refused stock WebGL2,
and both configured native adapter requests still returned null. The observable
correction is truthful, usable application behavior and an unmasked capability
non-pass. These results do not qualify native Firefox presentation or later
source changes. The intermediate queued-source correction has its own preserved
reproduction in the water-state record and still requires cumulative execution.

## Asynchronous lifecycle correction

The predecessor could continue after closure while awaiting adapter acquisition,
adapter information, device creation or canvas error-scope completion. That late
work could acquire resources after retirement, overwrite closed state, or take
ownership from a replacement initialization using the same manager.

Each asynchronous boundary now checks its generation before publishing state or
starting the next acquisition. A device returned after cancellation is destroyed
exactly once. Obsolete work rejects with
`WEBGPU_INITIALIZATION_CANCELLED` without modifying a replacement manager's
resources, diagnostics or readiness. Canvas configuration captures its actual
device/context owners across the error-scope await. A closed generation cannot
publish successful configuration later. New acquisition also clears stale
adapter metadata before probing.

The [matched deterministic reproduction](../benchmarks/native-webgpu-completion-002/device-cancellation-reproduction.json)
executes the exact predecessor and corrected manager sources. The predecessor
resolved the obsolete request successfully, replaced the replacement device with
the obsolete device, and configured the replacement canvas a second time using
that obsolete device. The corrected source rejects the obsolete operation,
destroys its late device once, and leaves the replacement device/configuration
intact. This is a CPU lifecycle reproduction, not a browser or GPU measurement.

Missing API and null-adapter results use the distinct
`WEBGPU_API_UNAVAILABLE` and `WEBGPU_ADAPTER_UNAVAILABLE` codes. Request/device,
context, configuration and shader errors do not acquire an unavailable label
merely because their prose mentions an adapter. Runtime fallback preserves the
typed evidence and retains ordinary WebGL2 presentation.

Reselection now reports the live compatibility backend while its retired native
platform is replaced. Manager/canvas construction errors are inside the same
fallback boundary as asynchronous initialization, so they retain failure evidence
and retire a partially constructed manager instead of leaving the UI stuck at
`initializing` with a rejected selection promise.

## Qualification ledger and CI policy

The Firefox observer emits `compatibility-matrix.json` with independent rows:

| Obligation | Accepted meaning |
| --- | --- |
| Application behavior | Actual controls/movement or nine-room campaign, or the complete typed unsupported-startup UI and resource-retirement contract. Its scope is explicit. |
| Requested backend | PASS requires the requested renderer; UNSUPPORTED remains a non-pass. |
| Native presentation | Requires a ready/open native presenter, at least one completed frame and an actual compositor capture with native ownership. Bootstrap failure is NOT_OBSERVED. |
| Gameplay | Unsupported startup cannot pass gameplay. Fallback presentation-mode checks are distinguished from a nine-room campaign. |
| Source | Runtime and observer hashes must remain unchanged. |
| Physical/visual/performance acceptance | Always false for these hosted correctness tools. |

An independent mandatory behavior job runs the ordinary index with WebGL
disabled, missing WebGPU API, null adapters and deliberate device rejection.
Faults are named and retained; API injection is confined to that negative-control
runner. Normal source, maps, controls, collision, progression and simulation are
not replaced. The ordinary Firefox capability jobs now propagate exit 2 rather
than converting UNSUPPORTED to success. Application or observer failures remain
exit 1. No watchdog is extended; the new negative-control runner caps each
protocol call at 30 seconds and each case at 240 seconds by default.

## Validation and remaining acceptance

`node tools/validate_native_capability_lifecycle.js` executes 125 deterministic
assertions against the production startup/lifecycle functions, including closure
and replacement at all five acquisition boundaries. The inherited lifecycle,
SM-505 presentation routing and first-failure snapshot suites pass. Firefox
observer negative controls reject missing/closed/uncompleted presentation,
untyped error prose, unsafe rejection UI, orphan resources, source drift and
overstated fallback reports. These are CPU behavior tests.

The first local five-case ordinary-page attempt is retained under
`artifacts/compatibility-behavior-002`: every browser launch failed with exit 127
because `/usr/bin/chromium` was a wrapper whose actual binary was absent.
No application or native pass is claimed from those attempts. Hosted execution
and cumulative exact-source runs must supply the actual browser evidence.

Stock Firefox on the owner's supported physical system, native visual
acceptance, and the unchanged GTX 1650 SUPER 4 GB / 1920×1080 eight-scene
300-warm-up / 600-retained / three-repeat performance contract remain open.
