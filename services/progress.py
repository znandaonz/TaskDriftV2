from typing import Optional

import models
import schemas
from models import PriorityType, RecurrenceType


def compute_subtask_progress(task: models.Task) -> tuple[int, int]:
    subtasks = task.subtasks or []
    total = len(subtasks)
    done_count = sum(1 for sub in subtasks if sub.done)
    return total, done_count


def task_to_out(
    task: models.Task,
    next_occurrence: Optional[models.Task] = None,
) -> schemas.TaskOut:
    sorted_subtasks = sorted(task.subtasks or [], key=lambda s: (s.position, s.id))
    total, done_count = compute_subtask_progress(task)
    tag_names = sorted({t.name for t in (task.tags_rel or [])})

    return schemas.TaskOut(
        id=task.id,
        title=task.title,
        done=task.done,
        created_at=task.created_at,
        due_date=task.due_date,
        tags=tag_names,
        position=task.position,
        notes=task.notes,
        list_id=task.list_id,
        recurrence=RecurrenceType(task.recurrence or RecurrenceType.none.value),
        recurrence_interval=task.recurrence_interval or 1,
        series_id=task.series_id,
        recurrence_anchor=task.recurrence_anchor,
        recurrence_index=task.recurrence_index or 0,
        priority=PriorityType(task.priority or PriorityType.none.value),
        subtasks=[schemas.SubtaskOut.model_validate(s) for s in sorted_subtasks],
        subtask_total=total,
        subtask_done=done_count,
        next_occurrence=task_to_out(next_occurrence) if next_occurrence is not None else None,
    )
