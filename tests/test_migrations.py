import os
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def alembic(tmp_path: Path, database: Path, target: str, command: str = "upgrade") -> None:
    env = os.environ.copy()
    env["DATABASE_URL"] = f"sqlite:///{database}"
    result = subprocess.run(
        [sys.executable, "-m", "alembic", command, target],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr


def test_fresh_migrations_and_downgrade(tmp_path):
    database = tmp_path / "fresh.db"
    alembic(tmp_path, database, "head")

    with sqlite3.connect(database) as conn:
        tables = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            )
        }
        columns = {row[1] for row in conn.execute("PRAGMA table_info(tasks)")}
        assert "idempotency_keys" in tables
        assert {"series_id", "recurrence_anchor", "recurrence_index"} <= columns

    alembic(tmp_path, database, "base", command="downgrade")
    with sqlite3.connect(database) as conn:
        tables = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            )
        }
        assert "tasks" not in tables
        assert "idempotency_keys" not in tables

    alembic(tmp_path, database, "head")


def test_legacy_comma_tags_migrate_and_series_anchor_backfills(tmp_path):
    database = tmp_path / "legacy.db"
    alembic(tmp_path, database, "0001_initial")

    with sqlite3.connect(database) as conn:
        conn.execute(
            "INSERT INTO tasks (title, done, created_at, due_date, tags, position) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            ("Legacy task", 0, "2026-01-01 12:00:00+00:00", "2026-01-31 12:00:00+00:00", "Work, Home", 0),
        )
        conn.commit()

    alembic(tmp_path, database, "0002_features")
    with sqlite3.connect(database) as conn:
        conn.execute(
            "UPDATE tasks SET recurrence='monthly', recurrence_interval=1 WHERE title='Legacy task'"
        )
        conn.commit()

    alembic(tmp_path, database, "head")

    with sqlite3.connect(database) as conn:
        tags = [row[0] for row in conn.execute("SELECT name FROM tags ORDER BY name")]
        assert tags == ["home", "work"]
        links = conn.execute("SELECT tag_id FROM task_tags").fetchall()
        assert len(links) == 2
        row = conn.execute(
            "SELECT recurrence_anchor, recurrence_index, series_id FROM tasks WHERE title='Legacy task'"
        ).fetchone()
        assert row[0] is not None
        assert row[1] == 0


def test_priority_migration_defaults_existing_rows_to_none(tmp_path):
    database = tmp_path / "priority.db"
    alembic(tmp_path, database, "0003_series_idempotency")
    with sqlite3.connect(database) as conn:
        conn.execute(
            "INSERT INTO tasks (title, done, created_at, position) VALUES (?, ?, ?, ?)",
            ("Existing task", 0, "2026-01-01 12:00:00+00:00", 0),
        )
        conn.commit()

    alembic(tmp_path, database, "head")
    with sqlite3.connect(database) as conn:
        assert conn.execute("SELECT priority FROM tasks").fetchall() == [("none",)]

    alembic(tmp_path, database, "0003_series_idempotency", command="downgrade")
    with sqlite3.connect(database) as conn:
        columns = {row[1] for row in conn.execute("PRAGMA table_info(tasks)")}
        assert "priority" not in columns
