# Native WebGPU portable evaluator

## Start playing

Extract the entire ZIP into a folder, then double-click `000PLAY.bat` on Windows.
The bundled `steelmoth-evaluator.exe` verifies the extracted files, starts a server
bound to `127.0.0.1`, and opens the normal game with explicit WebGPU selected.
Python, Node, Go, PowerShell scripts, installation and administrator rights are
not needed to play. Keep the server window open while playing; close it or press
Ctrl+C when finished.

`000WEBGL2.bat` opens the preserved WebGL2 compatibility game. The launcher uses
your default browser. To try another installed browser, copy the localhost URL
printed in the server window. Both launchers use the same game, maps and saves
when the browser and localhost origin are the same. Port 8768 is preferred so
saves persist across launches. If that port is occupied, a separate unused port
is chosen without attaching to an unknown service; that creates another browser
save origin for that run.

In game, use WASD/arrows to move, the mouse to aim, and Space/E near an objective
to pulse. G opens the graphics and renderer controls, P pauses, L revisits
unlocked rooms, and F2 opens the room editor. The optional launch menu is at
`http://127.0.0.1:<printed-port>/evaluator.html`.

## Candidate status

This is an experimental cumulative evaluator under Draft/HOLD. Explicit WebGPU
selection exercises the native ordinary-game presenter; Auto still chooses
WebGL2. Successful package verification does not establish visual, browser,
physical GPU or performance acceptance. The current mission report and retained
campaign evidence identify what was actually run. Physical target qualification
and owner acceptance remain required before release/default promotion.

## Source identity and integrity

`EVALUATOR_SOURCE.json` records the exact Git commit/tree and SHA-256 of every
packaged source/runtime file, launcher executable, and launcher build toolchain.
`SHA256SUMS.txt` provides an independent extraction inventory. Runtime engine,
map and image bytes come directly from the exact committed Git blobs. Windows
checkout CRLF conversion and other checkout filters cannot alter packaged
runtime bytes. Committed BAT line endings are retained. Git blob IDs and the
separate checkout hashes are recorded; checkout hashes detect build-time drift.
The launcher itself is compiled from `tools/native_evaluator/main.go`, included
with its tests. All runtime JavaScript source is included. The manifest also
records the traversed ordinary HTML/module/data/atlas dependency graph, so a
missing imported module, material image or PWA icon fails packaging before a
candidate is published. The complete engine, game data and generated asset
directories cover dynamic consumers as well; browser campaign execution remains
the check that those dependencies actually run.

The launcher verifies every listed file before serving and checks the exact
served bytes again for each request. Missing/changed files fail visibly. Only
listed package files and the source manifest can be served. The server binds
loopback only, accepts its own Host header, supports GET/HEAD, returns correct
JavaScript/JSON/image MIME types, and refuses traversal, links, unlisted files,
write requests and post-launch source changes. It has no file-writing API.
This local evaluator is not a deployed/PWA cache-migration qualification.

## Rebuild and verification

Building needs Python 3.10+ and a locally installed Go 1.18+ toolchain. Playing
needs neither. From a clean, committed checkout:

```text
python tools/build_native_evaluator.py --out artifacts/steelmoth-native-evaluator-windows.zip
```

The builder rejects uncommitted/untracked package sources, source links, hardlinks,
nonregular files, Windows-unsafe names and portable name collisions. It compiles
with CGO disabled and does not download dependencies. Before publication it
rechecks source hashes, validates every ZIP member against the embedded manifest,
then atomically publishes a new archive using a same-filesystem exclusive
hard link. A concurrent publisher cannot overwrite an existing candidate.
The executable is compiled from the verified staged Go source that is included
in the ZIP. The archive includes the matching engine/launcher source.

Run the 15 adversarial Python packaging tests with:

```text
python tools/validate_native_evaluator.py
```

These tests exercise missing dependencies, link/path aliases, dirty sources,
source drift, deterministic inventories, archive corruption and publication
races, including a clean CRLF checkout that must still package the original Git
blob bytes. They stub Go compilation to isolate packaging behavior; the actual clean
build and Go HTTP tests separately compile and execute the launcher.

Run the launcher HTTP/integrity tests on Linux/macOS with:

```text
GO111MODULE=off go test ./tools/native_evaluator
```

On Windows PowerShell set `$env:GO111MODULE='off'` before the same Go command.
A supported-target native executable can verify extraction without opening a
browser or binding a server:

```text
steelmoth-evaluator.exe -verify-only
```

`--target linux-amd64` and `--target darwin-arm64` produce the corresponding
standalone host when requested. Run `./steelmoth-evaluator` on those systems.
Cross-compilation proves a target binary was built; it does not claim that the
binary was executed on that operating system. The ordinary-game browser campaign
is documented in `docs/NATIVE_WEBGPU_GAMEPLAY_CAMPAIGN.md` in the source repository.
