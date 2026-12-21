# code-lab

Small programs, games and experiments — one folder per project, each self-contained and runnable with no build step where possible. Every project ships with its own tests and a README.

## Contents

| Path | What it is | Stack | Run |
|---|---|---|---|
| [`games/blockfall`](games/blockfall) | **Blockfall** — 2048 puzzle game in Go (Ebiten), cross-compiled to a single Windows `.exe` by CI (workflow `blockfall.yml`), no installer/cgo | Go 1.22 | `cd games/blockfall && go run .` or grab the CI-built `blockfall.exe` artifact |
| [`games/skybreak`](games/skybreak) | **SKYBREAK** — endless neon side-scrolling action runner-platformer: double jump, air dash, crawlers/flyers/turrets, orbs, ×8 combo, procedural chunks, synthesized audio | Vanilla HTML5 canvas 2D, ES modules, no deps | `python3 -m http.server 8000` inside the folder, open the printed URL |
| [`tools/focus`](tools/focus) | **focus** — terminal focus-session timer with SQLite history and stats (progress bar, Ctrl-C abort tracking, 7-day bar chart) | Python 3 stdlib (sqlite3, argparse) | `python3 tools/focus/focus.py start 25 --label deep-work` |

SKYBREAK is also playable online via GitHub Pages once enabled: <https://trisdaresa.github.io/code-lab/games/skybreak/>.

## Tests

- `games/skybreak`: `node --test test/engine.test.mjs` (Node 22+; 16 tests cover physics, level generation, AI, scoring and determinism)
- `games/blockfall`: `cd games/blockfall && go test ./internal/... -count=1` (rules package runs headless; the Windows build runs in CI)
- `tools/focus`: `python3 -m unittest -v test_focus.py`

## How these are built

Each program is specified here, authored with the Command Code CLI, and verified with real runs and tests before it lands. No third-party runtime dependencies unless a project's README says otherwise.

## License

MIT — see [LICENSE](LICENSE).
