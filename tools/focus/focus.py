#!/usr/bin/env python3
"""focus — a tiny terminal focus-session timer backed by SQLite."""

from __future__ import annotations

import argparse
import math
import os
import sqlite3
import sys
import time
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Callable, Iterable, Sequence

APP_NAME = "focus"
VERSION = "1.0.0"
DEFAULT_MINUTES = 25.0
DEFAULT_LABEL = "focus"
ZERO_MINUTES_DURATION_MINUTES = 0.05  # 3 seconds
DB_ENV = "FOCUS_DB"
TICK_ENV = "FOCUS_TICK"
DEFAULT_TICK = 1.0
ALLOWED_STATUSES = ("done", "aborted", "active")
PROGRESS_BAR_WIDTH = 10
CHART_BAR_WIDTH = 20

SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY,
    label TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    planned_seconds INTEGER NOT NULL,
    actual_seconds INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK(status IN ('done','aborted','active'))
);
"""

Clock = Callable[[], datetime]
Row = sqlite3.Row


@dataclass(frozen=True)
class Stats:
    sessions: int
    focus_minutes: float
    aborted: int
    longest_label: str
    longest_seconds: int


def db_path() -> Path:
    override = os.environ.get(DB_ENV)
    if override:
        return Path(override).expanduser()
    return Path.home() / ".local" / "share" / "focus" / "focus.db"


def connect(path: str | Path | None = None) -> sqlite3.Connection:
    resolved = Path(path).expanduser() if path is not None else db_path()
    resolved.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(resolved))
    conn.row_factory = sqlite3.Row
    init_schema(conn)
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    conn.execute(SCHEMA)
    conn.commit()


def iso(ts: datetime) -> str:
    return ts.isoformat(timespec="seconds")


def parse_started(value: str) -> datetime | None:
    try:
        return datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return None


def mark_stale_active(conn: sqlite3.Connection, now_fn: Clock = datetime.now) -> int:
    rows = conn.execute(
        "SELECT * FROM sessions WHERE status = 'active' ORDER BY id"
    ).fetchall()
    if not rows:
        return 0
    ended_at = iso(now_fn())
    for row in rows:
        conn.execute(
            "UPDATE sessions SET status = 'aborted', actual_seconds = ?, ended_at = ? "
            "WHERE id = ?",
            (int(row["planned_seconds"]), ended_at, row["id"]),
        )
    conn.commit()
    return len(rows)


def create_session(
    conn: sqlite3.Connection,
    label: str,
    planned_seconds: int,
    now_fn: Clock = datetime.now,
) -> int:
    mark_stale_active(conn, now_fn=now_fn)
    started_at = iso(now_fn())
    cur = conn.execute(
        "INSERT INTO sessions "
        "(label, started_at, ended_at, planned_seconds, actual_seconds, status) "
        "VALUES (?, ?, NULL, ?, 0, 'active')",
        (label, started_at, int(planned_seconds)),
    )
    conn.commit()
    return int(cur.lastrowid)


def finish_session(
    conn: sqlite3.Connection,
    session_id: int,
    status: str,
    actual_seconds: int,
    now_fn: Clock = datetime.now,
) -> None:
    if status not in ("done", "aborted"):
        raise ValueError(f"invalid final status: {status}")
    conn.execute(
        "UPDATE sessions SET status = ?, actual_seconds = ?, ended_at = ? WHERE id = ?",
        (status, int(actual_seconds), iso(now_fn()), int(session_id)),
    )
    conn.commit()


def fetch_recent(conn: sqlite3.Connection, limit: int = 10) -> list[Row]:
    return conn.execute(
        "SELECT * FROM sessions ORDER BY id DESC LIMIT ?", (int(limit),)
    ).fetchall()


def fetch_all(conn: sqlite3.Connection) -> list[Row]:
    return conn.execute("SELECT * FROM sessions ORDER BY id DESC").fetchall()


def fetch_active(conn: sqlite3.Connection) -> Row | None:
    return conn.execute(
        "SELECT * FROM sessions WHERE status = 'active' ORDER BY id DESC LIMIT 1"
    ).fetchone()


def fmt_duration(seconds: float) -> str:
    total = max(0, int(round(seconds)))
    hours, rem = divmod(total, 3600)
    minutes, secs = divmod(rem, 60)
    if hours:
        return f"{hours}h{minutes:02d}m"
    if minutes:
        return f"{minutes}m{secs:02d}s" if secs else f"{minutes}m"
    return f"{secs}s"


def duration_label(minutes: float) -> str:
    if float(minutes).is_integer():
        return f"{int(minutes)}m"
    return f"{minutes:g}m"


def _sessions_in_range(
    rows: Iterable[Row], now: datetime, days: int
) -> list[Row]:
    end = now.date()
    start = end - timedelta(days=days - 1)
    selected: list[Row] = []
    for row in rows:
        started = parse_started(row["started_at"])
        if started is not None and start <= started.date() <= end:
            selected.append(row)
    return selected


def compute_stats(
    rows: Iterable[Row], now: datetime, days: int = 1
) -> Stats:
    in_range = _sessions_in_range(rows, now, days)
    completed = [r for r in in_range if r["status"] in ("done", "aborted")]
    done = [r for r in in_range if r["status"] == "done"]
    aborted = [r for r in in_range if r["status"] == "aborted"]
    focus_seconds = sum(int(r["actual_seconds"]) for r in done)
    longest = max(done, key=lambda r: int(r["actual_seconds"]), default=None)
    return Stats(
        sessions=len(completed),
        focus_minutes=focus_seconds / 60.0,
        aborted=len(aborted),
        longest_label=str(longest["label"]) if longest is not None else "—",
        longest_seconds=int(longest["actual_seconds"]) if longest is not None else 0,
    )


def daily_minutes(
    rows: Iterable[Row], now: datetime, days: int = 7
) -> list[tuple[date, float]]:
    end = now.date()
    day_list = [end - timedelta(days=days - 1 - i) for i in range(days)]
    totals: dict[date, int] = {d: 0 for d in day_list}
    for row in rows:
        if row["status"] != "done":
            continue
        started = parse_started(row["started_at"])
        if started is not None and started.date() in totals:
            totals[started.date()] += int(row["actual_seconds"])
    return [(d, totals[d] / 60.0) for d in day_list]


def bar_chart(day_minutes: Sequence[tuple[date, float]]) -> str:
    if not day_minutes:
        return ""
    max_minutes = max((m for _, m in day_minutes), default=0.0)
    lines: list[str] = []
    for day, minutes in day_minutes:
        if max_minutes > 0 and minutes > 0:
            blocks = max(1, int(round(minutes / max_minutes * CHART_BAR_WIDTH)))
        else:
            blocks = 0
        bar = "█" * blocks
        label = day.strftime("%a %d")
        lines.append(f"{label}  {bar:<{CHART_BAR_WIDTH}} {minutes:g}m")
    return "\n".join(lines)


def render_progress(
    duration: float, remaining: float, width: int = PROGRESS_BAR_WIDTH
) -> str:
    elapsed = max(0.0, duration - remaining)
    fraction = 1.0 if duration <= 0 else min(1.0, elapsed / duration)
    filled = int(round(fraction * width))
    bar = "#" * filled + "-" * (width - filled)
    total_secs = int(math.ceil(max(0.0, remaining)))
    minutes, secs = divmod(total_secs, 60)
    if minutes >= 60:
        hours, minutes = divmod(minutes, 60)
        time_str = f"{hours}:{minutes:02d}:{secs:02d}"
    else:
        time_str = f"{minutes:02d}:{secs:02d}"
    return f"[{bar}] {time_str} remaining"


def run_countdown(duration: float, tick: float, quiet: bool) -> None:
    deadline = time.monotonic() + duration
    while True:
        remaining = max(0.0, deadline - time.monotonic())
        if not quiet:
            sys.stdout.write("\r" + render_progress(duration, remaining))
            sys.stdout.flush()
        if remaining <= 0:
            break
        time.sleep(min(max(tick, 0.001), remaining))


def get_tick() -> float:
    raw = os.environ.get(TICK_ENV)
    if raw is None:
        return DEFAULT_TICK
    try:
        value = float(raw)
    except ValueError:
        return DEFAULT_TICK
    return value if value > 0 else DEFAULT_TICK


def non_negative_float(value: str) -> float:
    try:
        parsed = float(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"not a number: {value!r}") from exc
    if parsed < 0:
        raise argparse.ArgumentTypeError("minutes must be non-negative")
    return parsed


def positive_int(value: str) -> int:
    try:
        parsed = int(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"not an integer: {value!r}") from exc
    if parsed <= 0:
        raise argparse.ArgumentTypeError("must be a positive integer")
    return parsed


def cmd_start(args: argparse.Namespace) -> int:
    minutes = args.minutes_flag if args.minutes_flag is not None else args.minutes
    if minutes is None:
        minutes = DEFAULT_MINUTES
    if minutes == 0:
        minutes = ZERO_MINUTES_DURATION_MINUTES
    planned_seconds = max(1, int(round(minutes * 60)))
    duration = float(planned_seconds)
    label = args.label or DEFAULT_LABEL
    now_fn: Clock = datetime.now

    conn = connect()
    try:
        session_id = create_session(conn, label, planned_seconds, now_fn=now_fn)
        start = time.monotonic()
        try:
            run_countdown(duration, get_tick(), quiet=args.quiet)
        except KeyboardInterrupt:
            elapsed = int(round(time.monotonic() - start))
            finish_session(conn, session_id, "aborted", elapsed, now_fn=now_fn)
            if not args.quiet:
                sys.stdout.write("\n")
                sys.stdout.flush()
            print(f"Aborted: {label} {fmt_duration(elapsed)}")
            return 130

        elapsed = int(round(time.monotonic() - start))
        finish_session(conn, session_id, "done", elapsed, now_fn=now_fn)
        if not args.quiet:
            sys.stdout.write("\n\a")
            sys.stdout.flush()
        print(f"Done: {label} {duration_label(minutes)}")
        return 0
    finally:
        conn.close()


def cmd_log(args: argparse.Namespace) -> int:
    conn = connect()
    try:
        rows = fetch_recent(conn, args.n)
    finally:
        conn.close()

    if not rows:
        print("no sessions logged")
        return 0

    headers = ("ID", "LABEL", "DATE", "PLANNED", "ACTUAL", "STATUS")
    table: list[tuple[str, ...]] = []
    for row in rows:
        started = parse_started(row["started_at"])
        date_str = started.strftime("%Y-%m-%d") if started else str(row["started_at"])
        table.append(
            (
                str(row["id"]),
                str(row["label"]),
                date_str,
                fmt_duration(row["planned_seconds"]),
                fmt_duration(row["actual_seconds"]),
                str(row["status"]),
            )
        )

    widths = [
        max(len(headers[i]), *(len(r[i]) for r in table)) for i in range(len(headers))
    ]
    header_line = "  ".join(headers[i].ljust(widths[i]) for i in range(len(headers)))
    print(header_line.rstrip())
    print("  ".join("-" * w for w in widths))
    for r in table:
        print("  ".join(r[i].ljust(widths[i]) for i in range(len(headers))).rstrip())
    return 0


def cmd_stats(args: argparse.Namespace) -> int:
    conn = connect()
    try:
        rows = fetch_all(conn)
    finally:
        conn.close()

    now = datetime.now()
    days = 7 if args.week else 1
    stats = compute_stats(rows, now, days=days)

    period = "last 7 days" if args.week else "today"
    print(f"Period: {period}")
    print(f"Sessions: {stats.sessions}")
    print(f"Focus: {stats.focus_minutes:g}m")
    print(f"Aborted: {stats.aborted}")
    if stats.longest_label != "—":
        print(
            f"Longest: {stats.longest_label} "
            f"({fmt_duration(stats.longest_seconds)})"
        )
    else:
        print("Longest: —")
    print()
    print("Last 7 days (focus minutes):")
    print(bar_chart(daily_minutes(rows, now, days=7)))
    return 0


def cmd_active(args: argparse.Namespace) -> int:
    conn = connect()
    try:
        row = fetch_active(conn)
    finally:
        conn.close()

    if row is None:
        print("no active session")
        return 0

    started = parse_started(row["started_at"])
    elapsed = 0
    if started is not None:
        elapsed = max(0, int((datetime.now() - started).total_seconds()))
    print(
        f"Active: #{row['id']} {row['label']} started {row['started_at']} "
        f"({fmt_duration(elapsed)} elapsed, "
        f"planned {fmt_duration(row['planned_seconds'])})"
    )
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog=APP_NAME, description="Terminal focus-session timer backed by SQLite."
    )
    parser.add_argument(
        "--version", action="version", version=f"{APP_NAME} {VERSION}"
    )
    sub = parser.add_subparsers(dest="command", required=True)

    start = sub.add_parser("start", help="start a focus session")
    start.add_argument(
        "minutes",
        nargs="?",
        type=non_negative_float,
        default=None,
        help=f"session length in minutes (default {DEFAULT_MINUTES:g})",
    )
    start.add_argument(
        "--minutes",
        dest="minutes_flag",
        type=non_negative_float,
        default=None,
        help="session length in minutes (alternative to positional)",
    )
    start.add_argument(
        "--label", default=DEFAULT_LABEL, help=f"session label (default {DEFAULT_LABEL!r})"
    )
    start.add_argument(
        "--quiet", action="store_true", help="suppress the live countdown and bell"
    )
    start.set_defaults(func=cmd_start)

    log = sub.add_parser("log", help="show recent sessions")
    log.add_argument(
        "-n", type=positive_int, default=10, help="number of sessions to show (default 10)"
    )
    log.set_defaults(func=cmd_log)

    stats = sub.add_parser("stats", help="show focus statistics and 7-day chart")
    stats.add_argument(
        "--week", action="store_true", help="aggregate the last 7 days instead of today"
    )
    stats.set_defaults(func=cmd_stats)

    active = sub.add_parser("active", help="show the currently running session")
    active.set_defaults(func=cmd_active)

    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    sys.exit(main())
