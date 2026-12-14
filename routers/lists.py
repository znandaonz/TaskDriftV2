from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import asc, func
from sqlalchemy.orm import Session

import models
import schemas
from database import get_db

router = APIRouter(prefix="/lists", tags=["lists"])


def _list_to_out(task_list: models.TaskList, count: int) -> schemas.TaskListOut:
    return schemas.TaskListOut(
        id=task_list.id,
        name=task_list.name,
        color=task_list.color,
        position=task_list.position,
        task_count=count,
    )


@router.get("", response_model=list[schemas.TaskListOut])
def get_lists(db: Session = Depends(get_db)):
    lists = db.query(models.TaskList).order_by(asc(models.TaskList.position), asc(models.TaskList.id)).all()
    counts = dict(
        db.query(models.Task.list_id, func.count(models.Task.id))
        .filter(models.Task.done.is_(False), models.Task.list_id.is_not(None))
        .group_by(models.Task.list_id)
        .all()
    )
    return [_list_to_out(item, counts.get(item.id, 0)) for item in lists]


@router.post("", response_model=schemas.TaskListOut, status_code=201)
def create_list(payload: schemas.TaskListCreate, db: Session = Depends(get_db)):
    max_pos = db.query(func.max(models.TaskList.position)).scalar()
    next_pos = (max_pos + 1) if max_pos is not None else 0

    task_list = models.TaskList(
        name=payload.name,
        color=payload.color,
        position=next_pos,
    )
    db.add(task_list)
    db.commit()
    db.refresh(task_list)
    return _list_to_out(task_list, 0)


@router.put("/reorder", response_model=list[schemas.TaskListOut])
def reorder_lists(payload: schemas.ReorderRequest, db: Session = Depends(get_db)):
    existing = db.query(models.TaskList).all()
    existing_ids = {item.id for item in existing}
    submitted = payload.order
    if len(submitted) != len(set(submitted)) or set(submitted) != existing_ids:
        raise HTTPException(
            status_code=400,
            detail="order must contain a complete, unique set of all existing list IDs",
        )

    by_id = {item.id: item for item in existing}
    for index, list_id in enumerate(submitted):
        by_id[list_id].position = index

    db.commit()
    return get_lists(db)


@router.put("/{list_id}", response_model=schemas.TaskListOut)
def update_list(list_id: int, payload: schemas.TaskListUpdate, db: Session = Depends(get_db)):
    task_list = db.query(models.TaskList).filter(models.TaskList.id == list_id).first()
    if task_list is None:
        raise HTTPException(status_code=404, detail="List not found")

    if payload.name is not None:
        task_list.name = payload.name
    if payload.color is not None:
        task_list.color = payload.color

    db.commit()
    db.refresh(task_list)

    open_count = (
        db.query(func.count(models.Task.id))
        .filter(models.Task.list_id == list_id, models.Task.done.is_(False))
        .scalar()
        or 0
    )
    return _list_to_out(task_list, open_count)


@router.delete("/{list_id}", status_code=204)
def delete_list(list_id: int, db: Session = Depends(get_db)):
    task_list = db.query(models.TaskList).filter(models.TaskList.id == list_id).first()
    if task_list is None:
        raise HTTPException(status_code=404, detail="List not found")

    # Explicitly move tasks to Inbox (list_id = NULL) before deleting the list.
    db.query(models.Task).filter(models.Task.list_id == list_id).update(
        {models.Task.list_id: None},
        synchronize_session=False,
    )
    db.delete(task_list)
    db.commit()
    return None
