#!/usr/bin/env python3
"""Tests for focus.py."""

from __future__ import annotations

import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta
from pathlib import Path

import focus

HERE = Path(__file__).resolve().parent
FOCUS_PY = HERE / "focus.py"


class FocusTestBase(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.db_file = Path(self._tmp.name) / "focus.db"
        self.conn = focus.connect(self.db_file)
        self.addCleanup(self.conn.close)

    def insert_raw(
        self,
        label: str,
        started_at: datetime,
        ended_at: datetime | None,
        planned_seconds: int,
        actual_seconds: int,
        status: str,
    ) -> int:
        cur = self.conn.execute(
            "INSERT INTO sessions "
            "(label, started_at, ended_at, planned_seconds, actual_seconds, status) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                label,
                focus.iso(started_at),
                focus.iso(ended_at) if ended_at else None,
                planned_seconds,
                actual_seconds,
                status,
            ),
        )
        self.conn.commit()
        return int(cur.lastrowid)


class SchemaTests(FocusTestBase):
    def test_schema_creation(self) -> None:
        cols = {
            row["name"]: row for row in self.conn.execute("PRAGMA table_info(sessions)")
        }
        self.assertEqual(
            list(cols.keys()),
            [
                "id",
                "label",
                "started_at",
                "ended_at",
                "planned_seconds",
                "actual_seconds",
                "status",
            ],
        )
        self.assertEqual(int(cols["id"]["pk"]), 1)
        self.assertEqual(int(cols["label"]["notnull"]), 1)
        self.assertEqual(int(cols["started_at"]["notnull"]), 1)
        self.assertEqual(int(cols["ended_at"]["notnull"]), 0)
        self.assertEqual(int(cols["planned_seconds"]["notnull"]), 1)
        self.assertEqual(int(cols["actual_seconds"]["notnull"]), 1)
        self.assertEqual(int(cols["status"]["notnull"]), 1)
        self.assertEqual(int(cols["actual_seconds"]["dflt_value"]), 0)

        sql = self.conn.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='sessions'"
        ).fetchone()["sql"]
        self.assertIn("CHECK(status IN ('done','aborted','active'))", sql)

    def test_status_check_constraint(self) -> None:
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute(
                "INSERT INTO sessions "
                "(label, started_at, planned_seconds, actual_seconds, status) "
                "VALUES ('x', '2026-12-20T10:00:00', 60, 0, 'bogus')"
            )
        self.conn.rollback()

    def test_connect_creates_parent_directories(self) -> None:
        nested = Path(self._tmp.name) / "a" / "b" / "focus.db"
        conn = focus.connect(nested)
        conn.close()
        self.assertTrue(nested.exists())


class SessionTests(FocusTestBase):
    def test_insert_done_session(self) -> None:
        t0 = datetime(2026, 12, 20, 10, 0, 0)
        t1 = datetime(2026, 12, 20, 10, 25, 0)
        times = iter([t0, t1])
        now_fn = lambda: next(times)

        sid = focus.create_session(self.conn, "deep work", 1500, now_fn=now_fn)
        row = self.conn.execute(
            "SELECT * FROM sessions WHERE id = ?", (sid,)
        ).fetchone()
        self.assertEqual(row["status"], "active")
        self.assertIsNone(row["ended_at"])
        self.assertEqual(row["actual_seconds"], 0)

        focus.finish_session(self.conn, sid, "done", 1500, now_fn=now_fn)
        row = self.conn.execute(
            "SELECT * FROM sessions WHERE id = ?", (sid,)
        ).fetchone()
        self.assertEqual(row["status"], "done")
        self.assertEqual(row["label"], "deep work")
        self.assertEqual(row["planned_seconds"], 1500)
        self.assertEqual(row["actual_seconds"], 1500)
        self.assertEqual(row["ended_at"], focus.iso(t1))
        self.assertEqual(row["started_at"], focus.iso(t0))

    def test_insert_aborted_session(self) -> None:
        t0 = datetime(2026, 12, 20, 11, 0, 0)
        t1 = datetime(2026, 12, 20, 11, 4, 30)
        sid = focus.create_session(self.conn, "reading", 1500, now_fn=lambda: t0)
        focus.finish_session(self.conn, sid, "aborted", 270, now_fn=lambda: t1)
        row = self.conn.execute(
            "SELECT * FROM sessions WHERE id = ?", (sid,)
        ).fetchone()
        self.assertEqual(row["status"], "aborted")
        self.assertEqual(row["actual_seconds"], 270)
        self.assertEqual(row["ended_at"], focus.iso(t1))

    def test_stale_active_marked_aborted_on_start(self) -> None:
        t0 = datetime(2026, 12, 20, 12, 0, 0)
        stale_id = focus.create_session(
            self.conn, "crashed", 1200, now_fn=lambda: t0
        )
        t1 = datetime(2026, 12, 20, 12, 10, 0)
        new_id = focus.create_session(
            self.conn, "fresh", 600, now_fn=lambda: t1
        )

        stale = self.conn.execute(
            "SELECT * FROM sessions WHERE id = ?", (stale_id,)
        ).fetchone()
        self.assertEqual(stale["status"], "aborted")
        self.assertEqual(stale["actual_seconds"], 1200)
        self.assertEqual(stale["ended_at"], focus.iso(t1))

        fresh = self.conn.execute(
            "SELECT * FROM sessions WHERE id = ?", (new_id,)
        ).fetchone()
        self.assertEqual(fresh["status"], "active")
        self.assertIsNone(fresh["ended_at"])

        active = focus.fetch_active(self.conn)
        self.assertIsNotNone(active)
        self.assertEqual(active["id"], new_id)

    def test_mark_stale_active_handles_multiple_and_noop(self) -> None:
        t0 = datetime(2026, 12, 20, 13, 0, 0)
        self.insert_raw("a", t0, None, 300, 0, "active")
        self.insert_raw("b", t0, None, 600, 0, "active")
        count = focus.mark_stale_active(self.conn, now_fn=lambda: t0)
        self.assertEqual(count, 2)
        rows = self.conn.execute(
            "SELECT status, actual_seconds, ended_at FROM sessions ORDER BY id"
        ).fetchall()
        for row, planned in zip(rows, (300, 600)):
            self.assertEqual(row["status"], "aborted")
            self.assertEqual(row["actual_seconds"], planned)
            self.assertEqual(row["ended_at"], focus.iso(t0))
        self.assertEqual(focus.mark_stale_active(self.conn, now_fn=lambda: t0), 0)


class FormattingTests(unittest.TestCase):
    def test_fmt_duration(self) -> None:
        cases = [
            (0, "0s"),
            (1, "1s"),
            (3, "3s"),
            (59, "59s"),
            (60, "1m"),
            (90, "1m30s"),
            (1500, "25m"),
            (3600, "1h00m"),
            (3660, "1h01m"),
            (5400, "1h30m"),
        ]
        for seconds, expected in cases:
            with self.subTest(seconds=seconds):
                self.assertEqual(focus.fmt_duration(seconds), expected)

    def test_duration_label(self) -> None:
        self.assertEqual(focus.duration_label(25), "25m")
        self.assertEqual(focus.duration_label(0.05), "0.05m")

    def test_bar_chart(self) -> None:
        start = date(2026, 12, 14)
        data = [
            (start + timedelta(days=i), minutes)
            for i, minutes in enumerate([0.0, 15.0, 30.0, 60.0, 0.0, 45.0, 30.0])
        ]
        chart = focus.bar_chart(data)
        lines = chart.splitlines()
        self.assertEqual(len(lines), 7)
        self.assertIn("Mon 14", lines[0])
        self.assertIn("Sun 20", lines[6])
        self.assertNotIn("█", lines[0])
        self.assertIn("█" * 20, lines[3])  # 60m is the max
        self.assertIn("60m", lines[3])
        self.assertIn("█" * 5, lines[1])  # 15m = 1/4 of max width
        self.assertIn("0m", lines[4])

    def test_bar_chart_all_zero(self) -> None:
        days = [(date(2026, 12, 14) + timedelta(days=i), 0.0) for i in range(7)]
        chart = focus.bar_chart(days)
        self.assertEqual(len(chart.splitlines()), 7)
        self.assertNotIn("█", chart)

    def test_bar_chart_empty(self) -> None:
        self.assertEqual(focus.bar_chart([]), "")

    def test_render_progress(self) -> None:
        self.assertEqual(
            focus.render_progress(1500, 1500), "[----------] 25:00 remaining"
        )
        self.assertEqual(
            focus.render_progress(1500, 750), "[#####-----] 12:30 remaining"
        )
        self.assertEqual(
            focus.render_progress(1500, 0), "[##########] 00:00 remaining"
        )


class StatsTests(FocusTestBase):
    def setUp(self) -> None:
        super().setUp()
        self.now = datetime(2026, 12, 20, 15, 0, 0)  # Sunday

        # Today (2026-12-20)
        self.insert_raw(
            "deep work",
            datetime(2026, 12, 20, 9, 0),
            datetime(2026, 12, 20, 9, 25),
            1500,
            1500,
            "done",
        )
        self.insert_raw(
            "inbox",
            datetime(2026, 12, 20, 10, 0),
            datetime(2026, 12, 20, 10, 10),
            1500,
            600,
            "done",
        )
        self.insert_raw(
            "meeting",
            datetime(2026, 12, 20, 11, 0),
            datetime(2026, 12, 20, 11, 6),
            1500,
            360,
            "aborted",
        )
        # 3 days ago (in week, not today)
        self.insert_raw(
            "writing",
            datetime(2026, 12, 17, 14, 0),
            datetime(2026, 12, 17, 14, 20),
            1500,
            1200,
            "done",
        )
        # 8 days ago (excluded from 7-day window)
        self.insert_raw(
            "old",
            datetime(2026, 12, 12, 8, 0),
            datetime(2026, 12, 12, 9, 0),
            3600,
            3600,
            "done",
        )

    def test_compute_stats_today(self) -> None:
        rows = focus.fetch_all(self.conn)
        stats = focus.compute_stats(rows, self.now, days=1)
        self.assertEqual(stats.sessions, 3)
        self.assertAlmostEqual(stats.focus_minutes, 35.0)
        self.assertEqual(stats.aborted, 1)
        self.assertEqual(stats.longest_label, "deep work")
        self.assertEqual(stats.longest_seconds, 1500)

    def test_compute_stats_week(self) -> None:
        rows = focus.fetch_all(self.conn)
        stats = focus.compute_stats(rows, self.now, days=7)
        self.assertEqual(stats.sessions, 4)
        self.assertAlmostEqual(stats.focus_minutes, 55.0)
        self.assertEqual(stats.aborted, 1)
        self.assertEqual(stats.longest_label, "deep work")
        self.assertEqual(stats.longest_seconds, 1500)

    def test_compute_stats_empty(self) -> None:
        stats = focus.compute_stats([], self.now, days=1)
        self.assertEqual(stats.sessions, 0)
        self.assertAlmostEqual(stats.focus_minutes, 0.0)
        self.assertEqual(stats.aborted, 0)
        self.assertEqual(stats.longest_label, "—")
        self.assertEqual(stats.longest_seconds, 0)

    def test_daily_minutes(self) -> None:
        rows = focus.fetch_all(self.conn)
        series = focus.daily_minutes(rows, self.now, days=7)
        self.assertEqual(len(series), 7)
        self.assertEqual(series[0][0], date(2026, 12, 14))
        self.assertEqual(series[-1][0], date(2026, 12, 20))
        by_day = dict(series)
        self.assertAlmostEqual(by_day[date(2026, 12, 20)], 35.0)
        self.assertAlmostEqual(by_day[date(2026, 12, 17)], 20.0)
        self.assertAlmostEqual(by_day[date(2026, 12, 14)], 0.0)
        self.assertNotIn(date(2026, 12, 12), by_day)


class CliEndToEndTests(unittest.TestCase):
    def test_start_quiet_then_log(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db = str(Path(tmp) / "focus.db")
            env = os.environ.copy()
            env[focus.DB_ENV] = db
            env[focus.TICK_ENV] = "0.05"

            result = subprocess.run(
                [
                    sys.executable,
                    str(FOCUS_PY),
                    "start",
                    "0.05",
                    "--label",
                    "smoke",
                    "--quiet",
                ],
                env=env,
                capture_output=True,
                text=True,
                timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("Done: smoke 0.05m", result.stdout)

            conn = focus.connect(db)
            try:
                rows = focus.fetch_all(conn)
            finally:
                conn.close()
            self.assertEqual(len(rows), 1)
            row = rows[0]
            self.assertEqual(row["label"], "smoke")
            self.assertEqual(row["status"], "done")
            self.assertEqual(row["planned_seconds"], 3)
            self.assertGreaterEqual(row["actual_seconds"], 3)
            self.assertLess(row["actual_seconds"], 30)
            self.assertIsNotNone(row["ended_at"])

            log_result = subprocess.run(
                [sys.executable, str(FOCUS_PY), "log"],
                env=env,
                capture_output=True,
                text=True,
                timeout=30,
            )
            self.assertEqual(log_result.returncode, 0, log_result.stderr)
            self.assertIn("smoke", log_result.stdout)
            self.assertIn("done", log_result.stdout)


if __name__ == "__main__":
    unittest.main()
