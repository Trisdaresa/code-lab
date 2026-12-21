# blockfall — 2048 in Go, cross-compiled to a Windows .exe

A complete, small game written in **Go** with **Ebiten v2**. Built and cross-compiled
from Linux; runs on Windows as a single 8.6 MB `.exe` with no installer, no runtime and no
DLLs — Ebiten is pure Go on Windows, so `CGO_ENABLED=0` produces a static binary.

| | |
|---|---|
| Download | [Releases](https://github.com/Trisdaresa/blockfall/releases) — `blockfall.exe` + `.sha256` |
| Platform | Windows 10/11 x64 |
| Controls | Arrows or WASD · `R` new game · `U` undo · `Esc` quit |
| Best score | `%AppData%\blockfall-2048\best.txt` |
| Licence | MIT |

## Run it on Windows

Download `blockfall.exe` from **Releases** (the repo deliberately does not commit binaries),
double-click it. Windows SmartScreen will warn — the binary is unsigned
(signing certificates cost money; an unsigned build always trips this). Click
**More info → Run anyway**. If you'd rather not, build it yourself from source with the
commands below and the warning still appears, because it's about the signature, not the
code.

## Build

Cross-compile from Linux/macOS — this is what produced the shipped `.exe`:

```bash
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 \
  go build -trimpath -ldflags="-s -w -H=windowsgui" -o blockfall.exe .
```

`-H=windowsgui` is what stops a console window opening behind the game. Native build on
Windows is the same command without the `GOOS`/`GOARCH` prefix. `CGO_ENABLED=0` matters:
it keeps the build free of a C toolchain, which is exactly why Go was the right pick here
and Rust (needing a mingw linker) was not.

## Layout

```
blockfall/
├── main.go                  Ebiten: window, drawing, input, best-score persistence
├── internal/game/
│   ├── game.go              board, slide/merge rules, spawn, game-over test — no UI imports
│   └── game_test.go         13 tests, incl. 200 simulated games
├── .github/workflows/
│   └── build.yml            CI: gofmt + vet + test, then cross-compile the .exe
├── go.mod / go.sum          Go 1.22, Ebiten v2.7.10, no cgo
└── LICENSE                  MIT
```

## CI

`.github/workflows/build.yml` runs on every push and PR: `gofmt` check, `go vet`, the test
suite, then a **Linux runner cross-compiles the Windows binary** and asserts it with
`file | grep "PE32+ executable (GUI)"` before uploading it as an artifact. Push a `v*` tag
and the same job attaches the `.exe` and its checksum to a GitHub Release.

This is the reason the repo exists: the binary is rebuilt from the tagged source rather than
handed around as a file, and a change that breaks the merge rules fails CI before it ships.

The rules live in `internal/game` with **no Ebiten import**, so `go test` runs headless on
any machine. That separation is deliberate: it's the only way to prove the game is correct
on a host that cannot execute the Windows binary.

## What was verified, and what wasn't

**Verified here:**

- `go test ./...` — 13 tests, all passing. Fixed cases for merge direction, the
  "each tile merges once per move" rule (`2,2,4 → 4,4`, never `8`), blocked-board no-ops,
  spawn placement and the ~10% four-tile rate.
- `TestRandomGames` plays **200 full games** to a locked board, asserting every move:
  tile values stay powers of two, a move never changes the tile sum (merges preserve it:
  `2+2=4`), only a spawn adds tiles, and the loop ends with `CanMove() == false`.
- The game itself was run under a virtual X display (Xvfb + software GL) with real
  keystrokes fed in via `xdotool`, then screenshotted: mid-game tiles, the game-over
  scrim, and the score persisting between runs.
- Both builds (`linux/amd64` for the test run, `windows/amd64` shipped) compile with
  `GOTOOLCHAIN=local` on Go 1.22 — no newer toolchain needed.
- `file blockfall.exe` → `PE32+ executable (GUI) x86-64, for MS Windows`.

**Not verified:** execution on real Windows hardware. Nothing about the code is
Windows-specific — Ebiten's Windows backend is its best-tested path — but I can't claim a
double-click test I didn't do. If it misbehaves, the thing to send me is what the window
does on launch.

## Deliberate limits

No animation, no sound, no touch input, fixed 520×604 window. Each is a small addition; the
game is complete without them, and animation in particular is where a small game turns into
a large one.

## Fixes found by the verification pass

Two real bugs, both only visible when the thing actually ran:

1. The game-over overlay was cream at 88% opacity over cream tiles — the final board
   disappeared into it. Replaced with a dark scrim (`#3a332c` at 55%), which is also more
   readable.
2. `Size` collided when the logic moved into `internal/game` — a `text.GoTextFace{Size:}`
   literal got rewritten to `game.Size:`. Caught by the build, not by review.
