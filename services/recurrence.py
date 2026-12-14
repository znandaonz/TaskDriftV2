import calendar
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

import models
from models import RecurrenceType


def advance_due_date(
    original_due_date: Optional[datetime],
    recurrence: RecurrenceType | str,
    interval: int = 1,
    today_utc: Optional[datetime] = None,
) -> Optional[datetime]:
    rec = RecurrenceType(recurrence) if not isinstance(recurrence, RecurrenceType) else recurrence
    if rec == RecurrenceType.none:
        return None

    step = max(1, int(interval or 1))

    if original_due_date is None:
        now = today_utc or datetime.now(timezone.utc)
        now_utc = now.replace(tzinfo=timezone.utc) if now.tzinfo is None else now.astimezone(timezone.utc)
        anchor = datetime(now_utc.year, now_utc.month, now_utc.day, 12, 0, 0, tzinfo=timezone.utc)
    else:
        anchor = (
            original_due_date.replace(tzinfo=timezone.utc)
            if original_due_date.tzinfo is None
            else original_due_date.astimezone(timezone.utc)
        )

    if rec == RecurrenceType.daily:
        return anchor + timedelta(days=step)

    if rec == RecurrenceType.weekly:
        return anchor + timedelta(weeks=step)

    if rec == RecurrenceType.monthly:
        total_months = (anchor.month - 1) + step
        target_year = anchor.year + (total_months // 12)
        target_month = (total_months % 12) + 1
        max_day = calendar.monthrange(target_year, target_month)[1]
        target_day = min(anchor.day, max_day)
        return anchor.replace(year=target_year, month=target_month, day=target_day)

    return None


def create_next_occurrence(db: Session, completed_task: models.Task) -> Optional[models.Task]:
    rec = RecurrenceType(completed_task.recurrence or RecurrenceType.none.value)
    if rec == RecurrenceType.none:
        return None

    next_due = advance_due_date(
        completed_task.due_date,
        rec,
        completed_task.recurrence_interval or 1,
    )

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
