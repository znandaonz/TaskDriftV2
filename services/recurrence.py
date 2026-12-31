import calendar
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

import models
from models import RecurrenceType


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _anchor_for(
    original_due_date: Optional[datetime],
    today_utc: Optional[datetime] = None,
) -> datetime:
    if original_due_date is not None:
        return _utc(original_due_date)
    now = today_utc or datetime.now(timezone.utc)
    now_utc = _utc(now)
    return datetime(now_utc.year, now_utc.month, now_utc.day, 12, 0, 0, tzinfo=timezone.utc)


def occurrence_due_date(
    anchor: Optional[datetime],
    recurrence: RecurrenceType | str,
    interval: int = 1,
    index: int = 0,
    today_utc: Optional[datetime] = None,
) -> Optional[datetime]:
    """Return the due date for a zero-based occurrence in a recurrence series.

    Advancing from the stable anchor (instead of the previously clamped date)
    prevents monthly recurrence from drifting after a short month.
    """
    rec = RecurrenceType(recurrence) if not isinstance(recurrence, RecurrenceType) else recurrence
    if rec == RecurrenceType.none:
        return None

    step = max(1, int(interval or 1))
    occurrence_index = max(0, int(index or 0))
    total_steps = occurrence_index * step
    anchor = _anchor_for(anchor, today_utc)

    if rec == RecurrenceType.daily:
        return anchor + timedelta(days=total_steps)

    if rec == RecurrenceType.weekly:
        return anchor + timedelta(weeks=total_steps)

    if rec == RecurrenceType.monthly:
        total_months = (anchor.month - 1) + total_steps
        target_year = anchor.year + (total_months // 12)
        target_month = (total_months % 12) + 1
        max_day = calendar.monthrange(target_year, target_month)[1]
        target_day = min(anchor.day, max_day)
        return anchor.replace(year=target_year, month=target_month, day=target_day)

    return None


def advance_due_date(
    original_due_date: Optional[datetime],
    recurrence: RecurrenceType | str,
    interval: int = 1,
    today_utc: Optional[datetime] = None,
    index: int = 1,
) -> Optional[datetime]:
    """Advance one interval, keeping the historical single-step behavior."""
    rec = RecurrenceType(recurrence) if not isinstance(recurrence, RecurrenceType) else recurrence
    if rec == RecurrenceType.none:
        return None
    return occurrence_due_date(original_due_date, rec, interval, index, today_utc=today_utc)


def prepare_recurrence_task(
    task: models.Task,
    today_utc: Optional[datetime] = None,
) -> models.Task:
    """Ensure a recurring task has series identity and a stable anchor."""
    rec = RecurrenceType(task.recurrence or RecurrenceType.none.value)
    if rec == RecurrenceType.none:
        return task

    if not task.series_id:
        task.series_id = uuid.uuid4().hex
    if task.recurrence_anchor is None and task.due_date is not None:
        task.recurrence_anchor = _anchor_for(task.due_date, today_utc)
    if task.recurrence_index is None:
        task.recurrence_index = 0
    return task


def create_next_occurrence(db: Session, completed_task: models.Task) -> Optional[models.Task]:
    rec = RecurrenceType(completed_task.recurrence or RecurrenceType.none.value)
    if rec == RecurrenceType.none:
        return None

    prepare_recurrence_task(completed_task)

    if completed_task.recurrence_anchor is None:
        completed_task.recurrence_anchor = _anchor_for(None)
        completed_task.recurrence_index = 0

    next_index = int(completed_task.recurrence_index or 0) + 1
    anchor = completed_task.recurrence_anchor

    # A retry or a double-toggle must not create a second open occurrence.
    existing = (
        db.query(models.Task)
        .filter(
            models.Task.series_id == completed_task.series_id,
            models.Task.recurrence_index == next_index,
            models.Task.done.is_(False),
        )
        .order_by(models.Task.id)
        .first()
    )
    if existing is not None:
        return existing

    next_due = occurrence_due_date(anchor, rec, completed_task.recurrence_interval or 1, next_index)

    min_position = db.query(func.min(models.Task.position)).scalar()
    next_position = (min_position - 1) if min_position is not None else 0

    next_task = models.Task(
        title=completed_task.title,
        done=False,
        due_date=next_due,
        position=next_position,
        notes=completed_task.notes,
        list_id=completed_task.list_id,
        recurrence=rec.value,
        recurrence_interval=completed_task.recurrence_interval or 1,
        series_id=completed_task.series_id,
        recurrence_anchor=anchor,
        recurrence_index=next_index,
        priority=completed_task.priority or models.PriorityType.none.value,
    )
    next_task.tags_rel = list(completed_task.tags_rel)

    for sub in sorted(completed_task.subtasks, key=lambda s: s.position):
        next_task.subtasks.append(
            models.Subtask(
                title=sub.title,
                done=False,
                position=sub.position,
            )
        )

    db.add(next_task)
    db.flush()
    return next_task


def recompute_series_future(db: Session, task: models.Task) -> None:
    """Recompute open future occurrences when a series rule/anchor changes."""
    if task.series_id is None or task.recurrence == RecurrenceType.none.value:
        return

    anchor = task.recurrence_anchor or _anchor_for(task.due_date)
    current_index = int(task.recurrence_index or 0)
    future = (
        db.query(models.Task)
        .filter(
            models.Task.series_id == task.series_id,
            models.Task.id != task.id,
            models.Task.recurrence_index > current_index,
            models.Task.done.is_(False),
        )
        .all()
    )

    for row in future:
        row.recurrence = task.recurrence
        row.recurrence_interval = task.recurrence_interval or 1
        row.recurrence_anchor = anchor
        row.due_date = occurrence_due_date(
            anchor,
            task.recurrence,
            task.recurrence_interval or 1,
            int(row.recurrence_index or 0),
        )