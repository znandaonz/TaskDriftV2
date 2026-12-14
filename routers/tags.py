from fastapi import APIRouter, Depends
from sqlalchemy import asc, func
from sqlalchemy.orm import Session

import models
import schemas
from database import get_db

router = APIRouter(prefix="/tags", tags=["tags"])


@router.get("", response_model=list[schemas.TagOut])
def get_tags(db: Session = Depends(get_db)):
    rows = (
        db.query(
            models.Tag.id,
            models.Tag.name,
            func.count(models.task_tags.c.task_id).label("task_count"),
        )
        .outerjoin(models.task_tags, models.Tag.id == models.task_tags.c.tag_id)
        .group_by(models.Tag.id)
        .order_by(asc(models.Tag.name))
        .all()
    )
    return [
        schemas.TagOut(id=row.id, name=row.name, task_count=row.task_count)
        for row in rows
        if row.task_count > 0
    ]
