"""Add lists, tags, subtasks, recurrence, notes and migrate legacy tags

Revision ID: 0002_features
Revises: 0001_initial
Create Date: 2026-12-14 00:01:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0002_features"
down_revision: Union[str, None] = "0001_initial"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "lists",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("color", sa.String(length=20), nullable=False, server_default="#0d9488"),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index("ix_lists_id", "lists", ["id"])
    op.create_index("ix_lists_position", "lists", ["position"])

    op.create_table(
        "tags",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("name", sa.String(length=50), nullable=False, unique=True),
    )
    op.create_index("ix_tags_id", "tags", ["id"])
    op.create_index("ix_tags_name", "tags", ["name"], unique=True)

    op.create_table(
        "task_tags",
        sa.Column(
            "task_id",
            sa.Integer(),
            sa.ForeignKey("tasks.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
        sa.Column(
            "tag_id",
            sa.Integer(),
            sa.ForeignKey("tags.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
    )

    op.create_table(
        "subtasks",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column(
            "task_id",
            sa.Integer(),
            sa.ForeignKey("tasks.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("done", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index("ix_subtasks_id", "subtasks", ["id"])
    op.create_index("ix_subtasks_task_id", "subtasks", ["task_id"])
    op.create_index("ix_subtasks_position", "subtasks", ["position"])

    with op.batch_alter_table("tasks") as batch_op:
        batch_op.add_column(sa.Column("notes", sa.Text(), nullable=True))
        batch_op.add_column(sa.Column("list_id", sa.Integer(), nullable=True))
        batch_op.add_column(
            sa.Column("recurrence", sa.String(length=20), nullable=False, server_default="none")
        )
        batch_op.add_column(
            sa.Column("recurrence_interval", sa.Integer(), nullable=False, server_default="1")
        )
        batch_op.create_foreign_key(
            "fk_tasks_list_id",
            "lists",
            ["list_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_index("ix_tasks_list_id", ["list_id"])

    # Data migration: convert legacy comma-separated tasks.tags into tags + task_tags rows.
    conn = op.get_bind()
    tasks_table = sa.table(
        "tasks",
        sa.column("id", sa.Integer),
        sa.column("tags", sa.String),
    )
    tags_table = sa.table(
        "tags",
        sa.column("id", sa.Integer),
        sa.column("name", sa.String),
    )
    task_tags_table = sa.table(
        "task_tags",
        sa.column("task_id", sa.Integer),
        sa.column("tag_id", sa.Integer),
    )

    tag_id_by_name: dict[str, int] = {}
    existing_tag_rows = conn.execute(sa.select(tags_table.c.id, tags_table.c.name)).fetchall()
    for row in existing_tag_rows:
        tag_id_by_name[row.name.lower()] = row.id

    task_rows = conn.execute(sa.select(tasks_table.c.id, tasks_table.c.tags)).fetchall()
    for row in task_rows:
        raw_tags = row.tags or ""
        seen_for_task: set[int] = set()
        for piece in raw_tags.split(","):
            name = piece.strip().lower()[:50]
            if not name:
                continue
            tag_id = tag_id_by_name.get(name)
            if tag_id is None:
                res = conn.execute(tags_table.insert().values(name=name))
                if res.inserted_primary_key:
                    tag_id = res.inserted_primary_key[0]
                else:
                    tag_id = conn.execute(
                        sa.select(tags_table.c.id).where(tags_table.c.name == name)
                    ).scalar_one()
                tag_id_by_name[name] = tag_id
            if tag_id not in seen_for_task:
                seen_for_task.add(tag_id)
                conn.execute(
                    task_tags_table.insert().values(task_id=row.id, tag_id=tag_id)
                )

    with op.batch_alter_table("tasks") as batch_op:
        batch_op.drop_column("tags")


def downgrade() -> None:
    with op.batch_alter_table("tasks") as batch_op:
        batch_op.add_column(sa.Column("tags", sa.String(), nullable=True, server_default=""))

    conn = op.get_bind()
    tasks_table = sa.table("tasks", sa.column("id", sa.Integer), sa.column("tags", sa.String))
    tags_table = sa.table("tags", sa.column("id", sa.Integer), sa.column("name", sa.String))
    task_tags_table = sa.table(
        "task_tags",
        sa.column("task_id", sa.Integer),
        sa.column("tag_id", sa.Integer),
    )

    joined = conn.execute(
        sa.select(task_tags_table.c.task_id, tags_table.c.name).select_from(
            task_tags_table.join(tags_table, task_tags_table.c.tag_id == tags_table.c.id)
        )
    ).fetchall()
    by_task: dict[int, list[str]] = {}
    for row in joined:
        by_task.setdefault(row.task_id, []).append(row.name)
    for task_id, names in by_task.items():
        conn.execute(
            tasks_table.update()
            .where(tasks_table.c.id == task_id)
            .values(tags=",".join(sorted(names)))
        )

    with op.batch_alter_table("tasks") as batch_op:
        batch_op.drop_index("ix_tasks_list_id")
        batch_op.drop_constraint("fk_tasks_list_id", type_="foreignkey")
        batch_op.drop_column("recurrence_interval")
        batch_op.drop_column("recurrence")
        batch_op.drop_column("list_id")
        batch_op.drop_column("notes")

    op.drop_index("ix_subtasks_position", table_name="subtasks")
    op.drop_index("ix_subtasks_task_id", table_name="subtasks")
    op.drop_index("ix_subtasks_id", table_name="subtasks")
    op.drop_table("subtasks")
    op.drop_table("task_tags")
    op.drop_index("ix_tags_name", table_name="tags")
    op.drop_index("ix_tags_id", table_name="tags")
    op.drop_table("tags")
    op.drop_index("ix_lists_position", table_name="lists")
    op.drop_index("ix_lists_id", table_name="lists")
    op.drop_table("lists")
