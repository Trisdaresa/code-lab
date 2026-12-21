# focus

A tiny terminal focus-session timer backed by SQLite. Pure Python standard library, no dependencies.

## Requirements

- Python 3.12+

## Install

No packaging needed — just make the script executable and put it on your `PATH`:

```bash
chmod +x focus.py
ln -s "$PWD/focus.py" ~/.local/bin/focus
```

Or run it directly:

```bash
python3 focus.py --help
```

The database lives at `~/.local/share/focus/focus.db` and is created automatically.
Override the path with the `FOCUS_DB` environment variable.

## Usage

```bash
focus start [MINUTES] [--label TEXT] [--quiet]
focus log [-n N]
focus stats [--week]
focus active
focus --version
```

### `focus start`

Starts a countdown with a single-line progress bar:

```
[####------] 14:52 remaining
```

- `MINUTES` defaults to `25`. Pass `0` to run a quick 3-second session (0.05 min).
- `--minutes` is accepted as an alternative to the positional argument.
- `--label` names the session (default `focus`).
- `--quiet` suppresses the live countdown and terminal bell; the final summary is still printed.

On completion the row is stored as `done`, the terminal bell rings, and a summary is printed:

```
Done: deep work 25m
```

On `Ctrl-C` the session is stored as `aborted` with the elapsed seconds and the process exits with code `130`.

If a previous run crashed and left an `active` row, `focus start` marks that stale row `aborted` (counting its planned seconds) before starting the new session.

Set `FOCUS_TICK` (float seconds, default `1.0`) to change the countdown redraw interval — useful for tests:

```bash
FOCUS_TICK=0.05 focus start 0.05 --quiet
```

### `focus log`

Shows the most recent sessions (default 10):

```
ID  LABEL      DATE        PLANNED  ACTUAL  STATUS
--  ---------  ----------  -------  ------  ------
2   deep work  2026-12-20  25m      25m     done
1   reading    2026-12-20  25m      4m30s   aborted
```

### `focus stats`

Totals for today (or the last 7 days with `--week`): number of sessions, focus minutes
(sum of `actual_seconds` for `done` sessions), aborted count, longest session label, and a
7-day bar chart of focus minutes per day using unicode blocks:

```
Period: today
Sessions: 3
Focus: 35m
Aborted: 1
Longest: deep work (25m)

Last 7 days (focus minutes):
Mon 14                     0m
Tue 15  ████               12m
Wed 16  ████████           24m
...
Sun 20  ████████████████████ 35m
```

### `focus active`

Shows the currently running session (if any):

```
Active: #3 deep work started 2026-12-20T14:00:00 (2m10s elapsed, planned 25m)
```

Otherwise prints `no active session`.

## Database

SQLite table `sessions`:

| column           | type    | notes                                           |
|------------------|---------|-------------------------------------------------|
| id               | INTEGER | PRIMARY KEY                                     |
| label            | TEXT    | NOT NULL                                        |
| started_at       | TEXT    | NOT NULL, ISO-8601 local time                   |
| ended_at         | TEXT    | ISO-8601 local time                             |
| planned_seconds  | INTEGER | NOT NULL                                        |
| actual_seconds   | INTEGER | NOT NULL, DEFAULT 0                             |
| status           | TEXT    | NOT NULL, CHECK IN ('done','aborted','active')  |

## Tests

```bash
python3 -m unittest -v test_focus.py
```
