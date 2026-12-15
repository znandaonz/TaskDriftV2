"""Add recurrence series metadata and idempotency keys

Revision ID: 0003_series_idempotency
Revises: 0002_features
Create Date: 2026-12-15
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0003_series_idempotency"
down_revision: Union[str, None] = "0002_features"
branch_labels: Union[str, Sequence[None]] = None
depends_on: Union[str, Sequence[None]] = None


def upgrade() -> None:
    with op.batch_alter_table("tasks") as batch_op:
        batch_op.add_column(sa.Column("series_id", sa.String(length=36), nullable=True))
        batch_op.add_column(
            sa.Column("recurrence_anchor", sa.DateTime(timezone=True), nullable=True)
        )
        batch_op.add_column(
            sa.Column("recurrence_index", sa.Integer(), nullable=False, server_default="0")
        )

    op.create_index("ix_tasks_series_id", "tasks", ["series_id"])

    op.create_table(
        "idempotency_keys",
        sa.Column("key", sa.String(length=255), primary_key=True, nullable=False),
        sa.Column("endpoint", sa.String(length=100), nullable=False),
        sa.Column("request_hash", sa.String(length=64), nullable=False),
        sa.Column("response_status", sa.Integer(), nullable=False),
        sa.Column("response_body", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )

    # Legacy recurring tasks get an anchor when they have a due date. Tasks
    # without a due date keep NULL and will anchor to the completion date at
    # runtime; they remain usable but are not retroactively linked to any next
    # occurrence that may already exist.
    op.execute(
        "UPDATE tasks SET recurrence_anchor = due_date "
        "WHERE recurrence != 'none' AND recurrence_anchor IS NULL AND due_date IS NOT NULL"
    )


def downgrade() -> None:
    op.drop_index("ix_tasks_series_id", table_name="tasks")
    op.drop_table("idempotency_keys")
    with op.batch_alter_table("tasks") as batch_op:
        batch_op.drop_column("recurrence_index")
        batch_op.drop_column("recurrence_anchor")
        batch_op.drop_column("series_id")