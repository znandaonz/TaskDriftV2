from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import asc, func, or_
from sqlalchemy.orm import Session

import models
import schemas
from database import get_db
from services.idempotency import (
    get_idempotent_response,
    request_fingerprint,
    store_idempotent_response,
)
from services.progress import task_to_out
from services.recurrence import (
    create_next_occurrence,
    prepare_recurrence_task,
    recompute_series_future,
)
from services.tags import sync_task_tags

router = APIRouter(tags=["tasks"])


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("/tasks", response_model=list[schemas.TaskOut])
def list_tasks(
    list_id: Optional[str] = Query(default=None),
    tag: Optional[str] = Query(default=None),
    done: Optional[bool] = Query(default=None),
    q: Optional[str] = Query(default=None),
    limit: int = Query(default=500, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    query = db.query(models.Task)

    if list_id is not None and list_id.strip() != "":
        normalized_list = list_id.strip().lower()
        if normalized_list in ("inbox", "null", "none", "0"):
            query = query.filter(models.Task.list_id.is_(None))
        else:
            try:
                parsed_list_id = int(normalized_list)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="Invalid list_id filter") from exc
            query = query.filter(models.Task.list_id == parsed_list_id)

    if tag is not None and tag.strip() != "":
        tag_name = tag.strip().lower()
        query = query.join(models.Task.tags_rel).filter(func.lower(models.Tag.name) == tag_name)

    if done is not None:
        query = query.filter(models.Task.done == done)

    if q is not None and q.strip() != "":
        pattern = f"%{_escape_like(q.strip())}%"
        query = query.filter(
            or_(
                models.Task.title.ilike(pattern, escape="\\"),
                models.Task.notes.ilike(pattern, escape="\\"),
            )
        )

    tasks = (
        query.distinct()
        .order_by(asc(models.Task.position), asc(models.Task.id))
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [task_to_out(t) for t in tasks]


@router.post("/tasks", response_model=schemas.TaskOut, status_code=201)
def create_task(task: schemas.TaskCreate, db: Session = Depends(get_db)):
    if task.list_id is not None:
        target_list = db.query(models.TaskList).filter(models.TaskList.id == task.list_id).first()
        if target_list is None:
            raise HTTPException(status_code=404, detail="List not found")

    min_position = db.query(func.min(models.Task.position)).scalar()
    next_position = (min_position - 1) if min_position is not None else 0

    new_task = models.Task(
        title=task.title,
        done=False,
        due_date=task.due_date,
        position=next_position,
        notes=task.notes,
        list_id=task.list_id,
        recurrence=task.recurrence.value,
        recurrence_interval=task.recurrence_interval,
        priority=task.priority.value,
    )
    prepare_recurrence_task(new_task)
    sync_task_tags(db, new_task, list(task.tags) if isinstance(task.tags, list) else [])
    db.add(new_task)
    db.commit()
    db.refresh(new_task)
    return task_to_out(new_task)


@router.put("/tasks/reorder", response_model=list[schemas.TaskOut])
def reorder_tasks(payload: schemas.ReorderRequest, db: Session = Depends(get_db)):
    submitted = payload.order
    if not submitted:
        raise HTTPException(status_code=400, detail="order must contain at least one task ID")
    if len(submitted) != len(set(submitted)):
        raise HTTPException(status_code=400, detail="order must contain unique task IDs")

    existing_rows = (
        db.query(models.Task)
        .order_by(asc(models.Task.position), asc(models.Task.id))
        .all()
    )
    existing_ids = [task.id for task in existing_rows]
    unknown = [task_id for task_id in submitted if task_id not in set(existing_ids)]
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown task IDs: {unknown}")

    selected = set(submitted)
    remaining = [task.id for task in existing_rows if task.id not in selected]
    insert_at = existing_ids.index(submitted[0])
    ordered_ids = remaining[:insert_at] + submitted + remaining[insert_at:]

    tasks_by_id = {task.id: task for task in existing_rows}
    for index, task_id in enumerate(ordered_ids):
        tasks_by_id[task_id].position = index

    db.commit()
    ordered = db.query(models.Task).order_by(asc(models.Task.position), asc(models.Task.id)).all()
    return [task_to_out(task) for task in ordered]


def _restore_matches(task: models.Task, payload: schemas.TaskRestore) -> bool:
    if (
        task.title != payload.title
        or bool(task.done) != bool(payload.done)
        or task.position != payload.position
        or (task.notes or None) != (payload.notes or None)
        or task.list_id != payload.list_id
        or (task.recurrence or models.RecurrenceType.none.value) != payload.recurrence.value
        or (task.recurrence_interval or 1) != payload.recurrence_interval
        or (task.priority or models.PriorityType.none.value) != payload.priority.value
        or (task.series_id or None) != (payload.series_id or None)
        or int(task.recurrence_index or 0) != int(payload.recurrence_index)
    ):
        return False

    if _normalize_dt(task.due_date) != _normalize_dt(payload.due_date):
        return False
    if _normalize_dt(task.recurrence_anchor) != _normalize_dt(payload.recurrence_anchor):
        return False
    if sorted(t.name for t in task.tags_rel) != sorted(payload.tags):
        return False

    existing_subs = sorted(task.subtasks, key=lambda s: s.id)
    incoming_subs = sorted(payload.subtasks, key=lambda s: s.id)
    if len(existing_subs) != len(incoming_subs):
        return False
    for old, new in zip(existing_subs, incoming_subs):
        if old.id != new.id or old.title != new.title or bool(old.done) != bool(new.done) or old.position != new.position:
            return False
    return True


def _normalize_dt(value: Optional[datetime]) -> Optional[datetime]:
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


@router.put("/tasks/{task_id}", response_model=schemas.TaskOut)
def update_task(
    task_id: int,
    update: schemas.TaskUpdate,
    request: Request,
    db: Session = Depends(get_db),
):
    task = db.query(models.Task).filter(models.Task.id == task_id).first()
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")

    idem_key = request.headers.get("idempotency-key")
    fingerprint = request_fingerprint(
        {"task_id": task_id, **update.model_dump(mode="json", exclude_unset=True)}
    )
    if idem_key:
        cached = get_idempotent_response(db, idem_key, f"/tasks/{task_id}", fingerprint)
        if cached is not None:
            return cached["body"]

    was_done = bool(task.done)
    old_due_date = _normalize_dt(task.due_date)

    if update.title is not None:
        task.title = update.title
    if update.done is not None:
        task.done = update.done
    if update.clear_due_date:
        task.due_date = None
    elif update.due_date is not None:
        task.due_date = update.due_date

    if "notes" in update.model_fields_set:
        task.notes = update.notes

    if update.clear_list_id or ("list_id" in update.model_fields_set and update.list_id is None):
        task.list_id = None
    elif update.list_id is not None:
        target_list = db.query(models.TaskList).filter(models.TaskList.id == update.list_id).first()
        if target_list is None:
            raise HTTPException(status_code=404, detail="List not found")
        task.list_id = update.list_id

    if update.recurrence is not None:
        task.recurrence = update.recurrence.value
    if update.recurrence_interval is not None:
        task.recurrence_interval = update.recurrence_interval
    if update.priority is not None:
        task.priority = update.priority.value

    if update.tags is not None:
        sync_task_tags(db, task, list(update.tags) if isinstance(update.tags, list) else [])

    due_changed = (
        update.due_date is not None
        and not update.clear_due_date
        and _normalize_dt(update.due_date) != old_due_date
    )
    has_open_successor = False
    if due_changed and task.done is False and task.recurrence != models.RecurrenceType.none.value and task.series_id is not None:
        has_open_successor = (
            db.query(models.Task.id)
            .filter(
                models.Task.series_id == task.series_id,
                models.Task.id != task.id,
                models.Task.recurrence_index > (task.recurrence_index or 0),
                models.Task.done.is_(False),
            )
            .first()
            is not None
        )
    if (
        due_changed
        and task.done is False
        and task.recurrence != models.RecurrenceType.none.value
        and not has_open_successor
    ):
        task.recurrence_anchor = task.due_date
        task.recurrence_index = 0

    prepare_recurrence_task(task)

    next_occurrence: Optional[models.Task] = None
    if not was_done and task.done and task.recurrence != models.RecurrenceType.none.value:
        next_occurrence = create_next_occurrence(db, task)

    if task.recurrence != models.RecurrenceType.none.value:
        recompute_series_future(db, task)

    db.flush()
    response = schemas.TaskOut.model_validate(task_to_out(task, next_occurrence=next_occurrence))
    if idem_key:
        store_idempotent_response(
            db,
            idem_key,
            f"/tasks/{task_id}",
            fingerprint,
            200,
            response.model_dump(mode="json"),
        )
    db.commit()
    return response


@router.post("/tasks/restore", response_model=schemas.TaskOut)
def restore_task(payload: schemas.TaskRestore, db: Session = Depends(get_db)):
    if payload.list_id is not None:
        target_list = db.query(models.TaskList).filter(models.TaskList.id == payload.list_id).first()
        if target_list is None:
            payload.list_id = None

    existing = db.query(models.Task).filter(models.Task.id == payload.id).first()
    if existing is not None:
        if not _restore_matches(existing, payload):
            raise HTTPException(status_code=409, detail="Task ID already exists with different data")
        return task_to_out(existing)

    subtask_ids = [sub.id for sub in payload.subtasks]
    if subtask_ids:
        conflict = db.query(models.Subtask).filter(models.Subtask.id.in_(subtask_ids)).first()
        if conflict is not None:
            raise HTTPException(status_code=409, detail="Subtask ID already exists")

    task = models.Task(
        id=payload.id,
        title=payload.title,
        done=payload.done,
        created_at=payload.created_at,
        due_date=payload.due_date,
        position=payload.position,
        notes=payload.notes,
        list_id=payload.list_id,
        recurrence=payload.recurrence.value,
        recurrence_interval=payload.recurrence_interval,
        series_id=payload.series_id,
        recurrence_anchor=payload.recurrence_anchor,
        recurrence_index=payload.recurrence_index,
        priority=payload.priority.value,
    )
    sync_task_tags(db, task, list(payload.tags))
    db.add(task)

    for sub in payload.subtasks:
        db.add(
            models.Subtask(
                id=sub.id,
                task_id=task.id,
                title=sub.title,
                done=sub.done,
                position=sub.position,
            )
        )

    db.commit()
    db.refresh(task)
    return task_to_out(task)


@router.delete("/tasks/{task_id}", status_code=204)
def delete_task(task_id: int, db: Session = Depends(get_db)):
    task = db.query(models.Task).filter(models.Task.id == task_id).first()
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    db.delete(task)
    db.commit()
    return None


@router.post("/tasks/{task_id}/subtasks", response_model=schemas.SubtaskOut, status_code=201)
def create_subtask(task_id: int, payload: schemas.SubtaskCreate, db: Session = Depends(get_db)):
    task = db.query(models.Task).filter(models.Task.id == task_id).first()
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")

    max_pos = (
        db.query(func.max(models.Subtask.position))
        .filter(models.Subtask.task_id == task_id)
        .scalar()
    )
    next_pos = (max_pos + 1) if max_pos is not None else 0

    subtask = models.Subtask(
        task_id=task_id,
        title=payload.title,
        done=False,
        position=next_pos,
    )
    db.add(subtask)
    db.commit()
    db.refresh(subtask)
    return subtask


@router.put("/subtasks/{subtask_id}", response_model=schemas.SubtaskOut)
def update_subtask(subtask_id: int, payload: schemas.SubtaskUpdate, db: Session = Depends(get_db)):
    subtask = db.query(models.Subtask).filter(models.Subtask.id == subtask_id).first()
    if subtask is None:
        raise HTTPException(status_code=404, detail="Subtask not found")

    if payload.title is not None:
        subtask.title = payload.title
    if payload.done is not None:
        subtask.done = payload.done

    db.commit()
    db.refresh(subtask)
    return subtask


@router.delete("/subtasks/{subtask_id}", status_code=204)
def delete_subtask(subtask_id: int, db: Session = Depends(get_db)):
    subtask = db.query(models.Subtask).filter(models.Subtask.id == subtask_id).first()
    if subtask is None:
        raise HTTPException(status_code=404, detail="Subtask not found")
    db.delete(subtask)
    db.commit()
    return None


@router.put("/tasks/{task_id}/subtasks/reorder", response_model=list[schemas.SubtaskOut])
def reorder_subtasks(task_id: int, payload: schemas.ReorderRequest, db: Session = Depends(get_db)):
    task = db.query(models.Task).filter(models.Task.id == task_id).first()
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")

    existing = db.query(models.Subtask).filter(models.Subtask.task_id == task_id).all()
    existing_ids = {s.id for s in existing}
    submitted = payload.order
    if len(submitted) != len(set(submitted)) or set(submitted) != existing_ids:
        raise HTTPException(
            status_code=400,
            detail="order must contain a complete, unique set of all subtask IDs for this task",
        )

    by_id = {s.id: s for s in existing}
    for index, sub_id in enumerate(submitted):
        by_id[sub_id].position = index

    db.commit()
    return (
        db.query(models.Subtask)
        .filter(models.Subtask.task_id == task_id)
        .order_by(asc(models.Subtask.position), asc(models.Subtask.id))
        .all()
    )
