from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import asc, func, or_
from sqlalchemy.orm import Session

import models
import schemas
from database import get_db
from services.progress import task_to_out
from services.recurrence import create_next_occurrence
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

    tasks = query.distinct().order_by(asc(models.Task.position), asc(models.Task.id)).all()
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
    )
    sync_task_tags(db, new_task, list(task.tags) if isinstance(task.tags, list) else [])
    db.add(new_task)
    db.commit()
    db.refresh(new_task)
    return task_to_out(new_task)


@router.put("/tasks/reorder", response_model=list[schemas.TaskOut])
def reorder_tasks(payload: schemas.ReorderRequest, db: Session = Depends(get_db)):
    existing_ids = {row[0] for row in db.query(models.Task.id).all()}
    submitted = payload.order
    if len(submitted) != len(set(submitted)) or set(submitted) != existing_ids:
        raise HTTPException(
            status_code=400,
            detail="order must contain a complete, unique set of all existing task IDs",
        )

    tasks_by_id = {t.id: t for t in db.query(models.Task).all()}
    for index, task_id in enumerate(submitted):
        tasks_by_id[task_id].position = index

    db.commit()
    ordered = db.query(models.Task).order_by(asc(models.Task.position), asc(models.Task.id)).all()
    return [task_to_out(t) for t in ordered]


@router.put("/tasks/{task_id}", response_model=schemas.TaskOut)
def update_task(task_id: int, update: schemas.TaskUpdate, db: Session = Depends(get_db)):
    task = db.query(models.Task).filter(models.Task.id == task_id).first()
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")

    was_done = bool(task.done)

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

    if update.tags is not None:
        sync_task_tags(db, task, list(update.tags) if isinstance(update.tags, list) else [])

    next_occurrence: Optional[models.Task] = None
    if not was_done and task.done and task.recurrence != models.RecurrenceType.none.value:
        next_occurrence = create_next_occurrence(db, task)

    db.commit()
    db.refresh(task)
    if next_occurrence is not None:
        db.refresh(next_occurrence)

    return task_to_out(task, next_occurrence=next_occurrence)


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
